"""Public commemorative, read-only SQLite dashboard. Entry is ceremonial."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
import time
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

DB = Path(os.environ.get('MEMORY_DB', '/var/lib/cove-memory/memory.sqlite'))
DIST = Path(os.environ.get('DASHBOARD_DIST', Path(__file__).resolve().parents[1] / 'dist'))
SECRET = os.environ.get('DASHBOARD_SECRET', '')
SECURE = os.environ.get('COOKIE_SECURE', '1') == '1'

# Explicit field allowlist: no credentials, request ledgers or diagnostic payloads.
TABLES = {
 'tracks': 'track_key,platform,external_track_id,title,artists_json,first_seen_at_utc,imported_at_utc,source',
 'listening_sessions': 'session_id,track_key,playback_source,started_at_utc,ended_at_utc,playback_status,playback_observed_at_utc,history_status,observed_play_count,level_credit_status,created_at_utc',
 'task_runs': 'run_id,schedule_key,scheduled_for_utc,started_at_utc,completed_at_utc,status,attempt_count,created_at_utc,updated_at_utc,revision',
 'music_decisions': 'decision_id,track_key,action_type,reason,operation_state,remote_ack_status,remote_verification_status,created_at_utc,updated_at_utc',
 'exploration_rounds': 'round_id,status,created_at,deadline,completed_at,revision,exploration_ended_at',
 'round_tracks': 'round_id,track_key,reason,cleanup',
 'audio_reviews': 'review_id,round_id,track_key,evidence_type,complete,version_match,decision,created_at',
 'round_operations': 'operation_id,round_id,track_key,kind,state,created_at,updated_at',
 'personality_snapshots': 'snapshot_id,version,summary,created_at_utc,status',
 'text_summary_versions': 'version,summary,created_at',
}

def connect():
    c = sqlite3.connect(DB.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA query_only=ON')
    return c

def rows(c, sql, args=()):
    return [dict(row) for row in c.execute(sql, args)]

def scalar(c, sql, args=()):
    return c.execute(sql, args).fetchone()[0]

def number(q, name, default, maximum):
    try:
        return min(maximum, max(0, int(q.get(name, [default])[0])))
    except ValueError:
        raise ValueError('分页参数必须为数字')

def data_api(path, q):
    with connect() as c:
        c.execute('BEGIN')
        if path == '/api/overview':
            counts = {t: scalar(c, 'SELECT count(*) FROM ' + t) for t in TABLES}
            activity = rows(c, "SELECT substr(created_at_utc,1,10) day,count(*) count FROM listening_sessions GROUP BY day ORDER BY day DESC LIMIT 14")
            artists = rows(c, "SELECT artists_json,count(*) count FROM tracks GROUP BY artists_json ORDER BY count DESC LIMIT 6")
            return {'counts': counts, 'activity': activity[::-1], 'artists': artists,
                    'recent': timeline(c, 'all', '', 0, 5)['items'], 'updated_at': datetime.now(timezone.utc).isoformat()}
        if path == '/api/tracks':
            search = q.get('q', [''])[0][:200]
            kind = q.get('filter', ['all'])[0]
            page = number(q, 'page', 0, 100000)
            where = " WHERE (instr(lower(t.title),lower(?))>0 OR instr(lower(t.artists_json),lower(?))>0 OR instr(t.external_track_id,?)>0)"
            if kind == 'observed':
                where += ' AND EXISTS(SELECT 1 FROM listening_sessions s WHERE s.track_key=t.track_key)'
            elif kind == 'unobserved':
                where += ' AND NOT EXISTS(SELECT 1 FROM listening_sessions s WHERE s.track_key=t.track_key)'
            args = (search, search, search)
            total = scalar(c, 'SELECT count(*) FROM tracks t' + where, args)
            items = rows(c, 'SELECT t.*, (SELECT count(*) FROM listening_sessions s WHERE s.track_key=t.track_key) observations, (SELECT count(*) FROM audio_reviews a WHERE a.track_key=t.track_key) reviews FROM tracks t' + where + ' ORDER BY imported_at_utc DESC,track_key LIMIT 20 OFFSET ?', args + (page * 20,))
            return {'items': items, 'total': total, 'page': page, 'page_size': 20}
        if path == '/api/track':
            key = q.get('key', [''])[0]
            return {'observations': rows(c, 'SELECT ' + TABLES['listening_sessions'] + ' FROM listening_sessions WHERE track_key=? ORDER BY created_at_utc DESC LIMIT 100', (key,)),
                    'reviews': rows(c, 'SELECT ' + TABLES['audio_reviews'] + ' FROM audio_reviews WHERE track_key=? ORDER BY created_at DESC LIMIT 100', (key,)),
                    'decisions': rows(c, 'SELECT ' + TABLES['music_decisions'] + ' FROM music_decisions WHERE track_key=? ORDER BY created_at_utc DESC LIMIT 100', (key,)),
                    'operations': rows(c, 'SELECT ' + TABLES['round_operations'] + ' FROM round_operations WHERE track_key=? ORDER BY created_at DESC LIMIT 100', (key,))}
        if path == '/api/timeline':
            return timeline(c, q.get('type', ['all'])[0], q.get('q', [''])[0][:200], number(q, 'page', 0, 100000), 20)
        if path == '/api/personality':
            versions = rows(c, 'SELECT ' + TABLES['personality_snapshots'] + ' FROM personality_snapshots ORDER BY version DESC LIMIT 100')
            selected = q.get('version', [''])[0]
            current = next((v for v in versions if str(v['version']) == selected), None) if selected else next((v for v in versions if v['status'] == 'ACTIVE'), None)
            details = {}
            if current:
                raw = c.execute('SELECT payload FROM personality_details WHERE snapshot_id=?', (current['snapshot_id'],)).fetchone()
                if raw:
                    payload = json.loads(raw[0])
                    details = {k: payload.get(k) for k in ['preferences','aversions','curiosities','uncertain','contradictions','stability']}
            return {'versions': versions, 'current': current, 'details': details,
                    'evidence': rows(c, 'SELECT evidence_type,count(*) count FROM audio_reviews GROUP BY evidence_type'),
                    'eligible': scalar(c, "SELECT count(*) FROM audio_reviews WHERE evidence_type='DIRECT_AUDIO' AND complete=1 AND version_match=1"),
                    'text_summary': rows(c, 'SELECT version,summary,created_at FROM text_summary_versions ORDER BY version DESC LIMIT 1')}
        if path == '/api/system':
            return {'database': 'connected', 'read_only': bool(scalar(c, 'PRAGMA query_only')), 'schema_version': scalar(c, 'PRAGMA user_version'),
                    'database_bytes': DB.stat().st_size, 'journal_mode': scalar(c, 'PRAGMA journal_mode'),
                    'checked_at': datetime.now(timezone.utc).isoformat(),
                    'tables': [{'name': t, 'count': scalar(c, 'SELECT count(*) FROM ' + t), 'columns': fields.split(',')} for t, fields in TABLES.items()]}
        if path == '/api/records':
            table = q.get('table', ['tracks'])[0]
            if table not in TABLES:
                raise ValueError('该数据表不允许访问')
            page = number(q, 'page', 0, 100000)
            fields = TABLES[table]
            search = q.get('q', [''])[0][:200]
            where = ' WHERE ' + ' OR '.join('instr(lower(CAST(' + f + ' AS TEXT)),lower(?))>0' for f in fields.split(','))
            args = (search,) * len(fields.split(','))
            return {'items': rows(c, 'SELECT ' + fields + ' FROM ' + table + where + ' ORDER BY ' + fields.split(',')[0] + ' LIMIT 20 OFFSET ?', args + (page * 20,)),
                    'columns': fields.split(','), 'total': scalar(c, 'SELECT count(*) FROM ' + table + where, args), 'page': page, 'page_size': 20}
        raise KeyError(path)

def timeline(c, kind, search, page, size):
    union = """
    SELECT s.session_id id,'observation' type,coalesce(t.title,s.track_key) title,s.playback_status status,s.created_at_utc time,'播放观察；不等同于完整播放' detail FROM listening_sessions s LEFT JOIN tracks t USING(track_key)
    UNION ALL SELECT d.decision_id,'decision',coalesce(t.title,d.action_type),d.operation_state,d.created_at_utc,coalesce(d.reason,'无说明') FROM music_decisions d LEFT JOIN tracks t USING(track_key)
    UNION ALL SELECT run_id,'task',schedule_key,status,created_at_utc,'任务运行记录' FROM task_runs
    UNION ALL SELECT round_id,'round',round_id,status,created_at,'音乐探索轮次' FROM exploration_rounds
    UNION ALL SELECT a.review_id,'review',coalesce(t.title,a.track_key),a.decision,a.created_at,a.evidence_type || ' · 完整性 ' || a.complete || ' · 版本匹配 ' || a.version_match FROM audio_reviews a LEFT JOIN tracks t USING(track_key)
    UNION ALL SELECT o.operation_id,'operation',coalesce(t.title,o.track_key),o.state,o.updated_at,o.kind FROM round_operations o LEFT JOIN tracks t USING(track_key)
    """
    base = ' FROM (' + union + ') WHERE (?=\'all\' OR type=?) AND (instr(lower(title),lower(?))>0 OR instr(lower(detail),lower(?))>0)'
    args = (kind, kind, search, search)
    return {'items': rows(c, 'SELECT *' + base + ' ORDER BY time DESC,id DESC LIMIT ? OFFSET ?', args + (size, page * size)),
            'total': scalar(c, 'SELECT count(*)' + base, args), 'page': page, 'page_size': size}

class Handler(BaseHTTPRequestHandler):
    attempts = {}

    def log_message(self, fmt, *args):
        # Never log cookies, credentials, query strings or record content.
        pass

    def reply(self, status, data, cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authenticated(self):
        try:
            cookies = SimpleCookie(self.headers.get('Cookie', ''))
            token = cookies['jarvis_session'].value
            expiry, signature = token.split('.')
            return int(expiry) > time.time() and hmac.compare_digest(signature, hmac.new(SECRET.encode(), expiry.encode(), hashlib.sha256).hexdigest())
        except (KeyError, ValueError):
            return False

    def do_POST(self):
        if self.path not in ('/api/login', '/api/logout'):
            return self.reply(405, {'error': '只读接口不允许写入'})
        origin = self.headers.get('Origin')
        if origin and urlsplit(origin).netloc != self.headers.get('Host'):
            return self.reply(403, {'error': '请求来源不匹配'})
        suffix = '; HttpOnly; SameSite=Strict; Path=/' + ('; Secure' if SECURE else '')
        if self.path == '/api/logout':
            return self.reply(200, {'ok': True}, 'jarvis_session=; Max-Age=0' + suffix)
        ip = self.headers.get('X-Real-IP', self.client_address[0])
        now = time.time()
        recent = [t for t in self.attempts.get(ip, []) if now - t < 300]
        if len(recent) >= 8:
            return self.reply(429, {'error': '尝试次数过多，请五分钟后重试'})
        self.attempts[ip] = recent + [now]
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2048:
                raise ValueError()
            body = json.loads(self.rfile.read(length))
            password = body.get('password', '')
            # This public archive accepts any string, including an empty password.
            valid = isinstance(password, str)
        except (ValueError, AttributeError):
            return self.reply(400, {'error': '登录请求格式无效'})
        if not valid:
            return self.reply(401, {'error': '入口内容格式无效'})
        self.attempts.pop(ip, None)
        expiry = str(int(now) + 43200)
        token = expiry + '.' + hmac.new(SECRET.encode(), expiry.encode(), hashlib.sha256).hexdigest()
        self.reply(200, {'ok': True}, 'jarvis_session=' + token + '; Max-Age=43200' + suffix)

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path.startswith('/api/'):
            if not self.authenticated():
                return self.reply(401, {'error': '请先登录'})
            if parsed.path == '/api/session':
                return self.reply(200, {'ok': True})
            try:
                return self.reply(200, data_api(parsed.path, parse_qs(parsed.query)))
            except ValueError as exc:
                return self.reply(400, {'error': str(exc)})
            except KeyError:
                return self.reply(404, {'error': '接口不存在'})
            except (sqlite3.Error, OSError):
                return self.reply(503, {'error': '数据库暂时不可用，请稍后重试'})
        target = (DIST / parsed.path.lstrip('/')).resolve()
        if not target.is_relative_to(DIST.resolve()):
            return self.reply(404, {'error': '页面不存在'})
        if not target.is_file():
            target = DIST / 'index.html'
        import mimetypes
        body = target.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(str(target))[0] or 'application/octet-stream')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(body)

if __name__ == '__main__':
    if len(SECRET) < 32:
        raise SystemExit('Configure DASHBOARD_SECRET before starting')
    ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8790'))), Handler).serve_forever()
