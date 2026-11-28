// One at a time (`services/one-at-a-time.ts`, through `Services`): GTNH and Create: Astral share the host, so the hub
// starts one only while the other is down; stops, a restart of the running one and services of no group pass.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RestartScheduler } from '../../src/servers/restarts.ts';
import type { ServerState } from '../../src/servers/servers.ts';
import { OneAtATimeRefused, Services, type Run } from '../../src/services/services.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(t: import('node:test').TestContext, updating: (serverId: string) => string | null = () => null) {
  const units: Record<string, string> = { 'gtnh.service': 'active', 'astral.service': 'inactive', 'caddy.service': 'inactive' };
  const online: Record<string, boolean> = { gtnh: true, astral: false };
  const ran: string[] = [];
  const run: Run = async (cmd, args) => {
    if (args[0] === 'show') return `ActiveState=${units[args.at(-1)!]}\nSubState=x\n`;
    ran.push(`${cmd} ${args.join(' ')}`);
    return '';
  };
  const names: Record<string, string> = { gtnh: 'GTNH', astral: 'Create: Astral' };
  const hub = {
    publishTarget: () => {},
    audit: () => {},
    get: (id: string) => (id in names ? ({ id, name: names[id], online: online[id], players: [] } as unknown as ServerState) : undefined),
  };
  const services = new Services(
    hub,
    {} as RestartScheduler,
    [
      { id: 'gtnh', unit: 'gtnh.service' },
      { id: 'astral', unit: 'astral.service' },
      { id: 'caddy', unit: 'caddy.service' },
    ],
    [
      { id: 'gtnh', service: 'gtnh', oneAtATime: 'oracle' },
      { id: 'astral', service: 'astral', oneAtATime: 'oracle' },
    ],
    [],
    run,
    undefined,
    updating,
  );
  services.start();
  t.after(() => services.stop());
  await sleep(5); // the first read of each unit
  return { services, units, online, ran };
}

test('a server of the group is refused a start while another runs, naming it', async (t) => {
  const { services, ran } = await world(t);
  await assert.rejects(services.act('astral', 'start', 'web:alex', 'alex'), (err: Error) => {
    assert.ok(err instanceof OneAtATimeRefused);
    assert.equal(err.message, 'Stop GTNH first: it shares the host one at a time with Create: Astral.');
    return true;
  });
  await assert.rejects(services.now('astral', 'restart', 'hub:restart'), OneAtATimeRefused); // a stopped one's restart is a start
  assert.deepEqual(ran, []);
});

test('a stop, a restart of the running one, and a service of no group go ahead', async (t) => {
  const { services, ran } = await world(t);
  await services.act('gtnh', 'restart', 'web:alex', 'alex');
  await services.act('caddy', 'start', 'web:alex', 'alex');
  await services.act('astral', 'stop', 'web:alex', 'alex');
  assert.deepEqual(ran.map((r) => r.split(' ').slice(1, 2)[0]), ['restart', 'start', 'stop']);
});

test('once the other is down, a start goes ahead; a unit still stopping or a server still online holds it', async (t) => {
  const { services, units, online, ran } = await world(t);
  units['gtnh.service'] = 'inactive'; // stopped, but its Mod hasn't said goodbye yet
  await services.read('gtnh');
  await assert.rejects(services.act('astral', 'start', 'web:alex', 'alex'), OneAtATimeRefused);
  online.gtnh = false;
  units['gtnh.service'] = 'deactivating';
  await services.read('gtnh');
  await assert.rejects(services.act('astral', 'start', 'web:alex', 'alex'), OneAtATimeRefused);
  units['gtnh.service'] = 'inactive';
  await services.read('gtnh');
  await services.act('astral', 'start', 'web:alex', 'alex');
  assert.equal(ran.length, 1);
});

test('two starts inside one poll: the second is refused, as the first counts as activating until read', async (t) => {
  const { services, units, online, ran } = await world(t);
  online.gtnh = false;
  units['gtnh.service'] = 'inactive';
  await services.read('gtnh');
  await services.act('astral', 'start', 'web:alex', 'alex'); // systemd hasn't been read since
  await assert.rejects(services.act('gtnh', 'start', 'web:bo', 'bo'), /Stop Create: Astral first/);
  assert.equal(ran.length, 1);
});

test('while a pack update runs on one server of the group, the other is refused its start: the job starts its own again', async (t) => {
  const { services, units, online, ran } = await world(t, (id) => (id === 'gtnh' ? 'pack update' : null));
  online.gtnh = false; // the job stopped it
  units['gtnh.service'] = 'inactive';
  await services.read('gtnh');
  await assert.rejects(services.act('astral', 'start', 'web:alex', 'alex'), /A pack update runs on GTNH/);
  await services.act('gtnh', 'start', 'pack', 'pack'); // the job's own start, at its gate
  assert.equal(ran.length, 1);
});

test('two starts asked at once: one runs, the other is refused before either systemctl returns', async (t) => {
  const { services, units, online, ran } = await world(t);
  online.gtnh = false;
  units['gtnh.service'] = 'inactive';
  await services.read('gtnh');
  const both = await Promise.allSettled([services.act('astral', 'start', 'web:alex', 'alex'), services.act('gtnh', 'start', 'web:bo', 'bo')]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal(ran.length, 1);
});
