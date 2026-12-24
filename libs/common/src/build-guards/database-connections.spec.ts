/**
 * Guards for small database connection pools (see docs/database-connections.md). An interactive transaction holds one
 * connection. If its callback also queries the main client, it needs a second one, so a few of them running at once
 * wait for each other until they time out. Those queries are also not rolled back with the transaction.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';

const ROOT = join(__dirname, '../../../..');

const sourceFiles = (dir: string): string[] => {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['node_modules', 'dist'].includes(entry.name) ? [] : sourceFiles(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('spec.ts') ? [path] : [];
  });
};

/** Counts the interactive transactions in a file and lists the lines where one uses the client it was opened on. */
const inspectTransactions = (fileName: string, content: string): { count: number; violations: string[] } => {
  const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  let count = 0;

  const findClientUse = (node: ts.Node, client: string): void => {
    if (ts.isPropertyAccessExpression(node) && node.getText() === client) {
      violations.push(`${fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, (child) => findClientUse(child, client));
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      '$transaction' === node.expression.name.text
    ) {
      const [callback] = node.arguments;
      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
        count++;
        findClientUse(callback.body, node.expression.expression.getText());
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  return { count, violations };
};

describe('interactive transactions', () => {
  it('detects a query on the main client (guards the guard)', () => {
    const code = (client: string): string => {
      const callback = `async (tx) => { await ${client}.user.findMany(); }`;
      return `class A { run() { return this.prisma.$transaction(${callback}); } }`;
    };

    expect(inspectTransactions('a.ts', code('this.prisma'))).toEqual({ count: 1, violations: ['a.ts:1'] });
    expect(inspectTransactions('a.ts', code('tx'))).toEqual({ count: 1, violations: [] });
  });

  it('only query through the transaction client', () => {
    const results = ['apps', 'libs']
      .flatMap((dir) => sourceFiles(join(ROOT, dir)))
      .map((path) => ({ path, content: readFileSync(path, 'utf8') }))
      .filter(({ content }) => content.includes('$transaction'))
      .map(({ path, content }) => inspectTransactions(relative(ROOT, path), content));

    expect(results.reduce((total, { count }) => total + count, 0)).toBeGreaterThanOrEqual(10);
    expect(results.flatMap(({ violations }) => violations)).toEqual([]);
  });
});

describe('.env.demo database URLs', () => {
  const databaseUrl = (key: string): URL => {
    const [, value] = readFileSync(join(ROOT, '.env.demo'), 'utf8').match(new RegExp(`^${key}="(.+)"$`, 'm')) ?? [];
    return new URL(value);
  };

  it('limits the connections of the pooled URL used by the services', () => {
    expect(databaseUrl('POOL_DATABASE_URL').searchParams.get('connection_limit')).toBe('3');
  });

  it('has no connection_limit in DATABASE_URL, which the seed scripts pass to psql', () => {
    expect(databaseUrl('DATABASE_URL').searchParams.has('connection_limit')).toBe(false);
  });
});
