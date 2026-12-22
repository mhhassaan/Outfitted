// Adds network delay between the API and a local Postgres, to test screens as if the database is far away.
//   DELAY=60 node scripts/perf/delay-proxy.mjs        (60 ms each way, so 120 ms for one round trip)
// Then start the API with a DATABASE_URL that uses port 5433. Development use only.
import net from 'node:net';

const delay = Number(process.env.DELAY ?? 60);
const listen = Number(process.env.LISTEN_PORT ?? 5433);
const target = Number(process.env.TARGET_PORT ?? 5432);

net
  .createServer((client) => {
    const server = net.connect(target, '127.0.0.1');
    const pipe = (from, to) =>
      from
        .on('data', (chunk) => setTimeout(() => to.writable && to.write(chunk), delay))
        .on('close', () => setTimeout(() => to.destroy(), delay))
        .on('error', () => to.destroy());
    pipe(client, server);
    pipe(server, client);
  })
  .listen(listen, '127.0.0.1', () => console.log(`delay proxy: ${listen} -> ${target}, ${delay} ms each way`));
