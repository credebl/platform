import * as fs from 'fs';
import * as path from 'path';

/**
 * Module decorators are evaluated on import, before `loadConfigSecrets()` has run, so an NKey seed held only in
 * OpenBao does not exist yet. `getNatsOptions` therefore has to be called from a factory, not in the decorator.
 */
describe('NATS client registration', () => {
  const root = path.resolve(__dirname, '../../..');

  function moduleFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return 'node_modules' === entry.name ? [] : moduleFiles(entryPath);
      }
      return entry.name.endsWith('.module.ts') ? [entryPath] : [];
    });
  }

  const readsNats = (file: string): boolean => fs.readFileSync(file, 'utf8').includes('getNatsOptions(');
  const files = [...moduleFiles(path.join(root, 'apps')), ...moduleFiles(path.join(root, 'libs'))].filter(readsNats);

  it('leaves no client registered without a factory', () => {
    const eager = [...moduleFiles(path.join(root, 'apps')), ...moduleFiles(path.join(root, 'libs'))].filter((file) => fs.readFileSync(file, 'utf8').includes('ClientsModule.register(')
    );

    // a client registered directly gets no credentials unless the secret was in the environment at import time
    expect(eager).toEqual([]);
  });

  it('finds the modules that register a NATS client', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it.each(files.map((file) => [path.relative(root, file)]))('%s reads its NATS secret inside a factory', (file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const calls = source.match(/getNatsOptions\(/g) ?? [];
    const factoryCalls =
      source.match(
        /useFactory: \(\): NatsOptions => \(\{\s*transport: Transport\.NATS,\s*options: getNatsOptions\(/g
      ) ?? [];

    expect(factoryCalls).toHaveLength(calls.length);
  });

  it.each(files.map((file) => [path.relative(root, file)]))('%s lists only clients in registerAsync', (file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    // unlike register(), registerAsync() treats every entry as a client, so a module listed here stops the service
    const list = source.slice(source.indexOf('ClientsModule.registerAsync(['));

    expect(list).not.toMatch(/\}\)\s*\},\s*[A-Z]\w*Module\b/);
  });
});
