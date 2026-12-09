// Fake Jeedom for the end-to-end tests: plain HTTP, CORS enabled, like a local Jeedom.
//   POST /core/api/jeeApi.php  JSON-RPC (ping, scenario::all, jeeObject::full, cmd::execCmd…)
//   GET  /core/api/jeeApi.php  HTTP API (type=cmd)
//   GET  /calls                 journal of the calls received
//   POST /reset                 clears the journal
import http from 'node:http';

const PORT = Number(process.env.FAKE_JEEDOM_PORT) || 4002;

const VALUES = { '101': 22.3, '102': 1 };
const STRUCTURE = [{
  id: '1',
  name: 'Maison',
  eqLogics: [{
    id: '10', name: 'Salon', eqType_name: 'virtual', isEnable: '1', isVisible: '1', object_id: '1',
    cmds: [
      { id: '101', name: 'Température', type: 'info', subType: 'numeric', unite: '°C', value: null, eqLogic_id: '10' },
      { id: '102', name: 'Lumière état', type: 'info', subType: 'binary', unite: '', value: 0, eqLogic_id: '10' },
      { id: '103', name: 'Lumière On', type: 'action', subType: 'other', unite: '', eqLogic_id: '10' },
    ],
  }],
}];

const calls = [];

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname === '/calls') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(calls));
    return;
  }
  if (url.pathname === '/reset') {
    calls.length = 0;
    res.writeHead(204);
    res.end();
    return;
  }

  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    if (!url.pathname.endsWith('/core/api/jeeApi.php')) { res.writeHead(404); res.end(); return; }

    if (req.method === 'POST') {
      const rpc = JSON.parse(body || '{}');
      const params = rpc.params || {};
      let result = [];
      if (rpc.method === 'ping') result = 'pong';
      else if (rpc.method === 'scenario::all') result = [{ id: '7', name: 'Retour maison', isActive: '1', state: 'stop', group: '', mode: 'provoc' }];
      else if (rpc.method === 'jeeObject::full') result = STRUCTURE;
      else if (rpc.method === 'cmd::execCmd') {
        if (Array.isArray(params.id)) {
          calls.push('cmd::execCmd[batch]');
          result = Object.fromEntries(params.id.map(id => [id, { value: VALUES[id] ?? '', collectDate: '2026-12-08 10:00:00' }]));
        } else {
          calls.push(`cmd::execCmd#${params.id}`);
          result = VALUES[params.id] ?? '';
        }
      }
      if (rpc.method !== 'cmd::execCmd') calls.push(rpc.method);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }));
      return;
    }

    calls.push(`GET type=${url.searchParams.get('type')}`);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(url.searchParams.get('type') === 'cmd' ? String(VALUES[url.searchParams.get('id')] ?? '') : '[]');
  });
}).listen(PORT, '0.0.0.0', () => console.log(`[fake-jeedom] http://0.0.0.0:${PORT}`));
