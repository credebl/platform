/**
 * Guards for the AWS Inspector remediation. They read the repository's build files, so a change that quietly
 * re-introduces npm/npx into the runtime images, lets the base images drift apart or breaks the startup wiring fails CI.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const dockerfiles = readdirSync(join(ROOT, 'Dockerfiles')).filter((name) => name.startsWith('Dockerfile.'));
const lastStage = (content: string): string => content.slice(content.lastIndexOf('\nFROM '));

describe('service Dockerfiles', () => {
  it('finds the Dockerfiles (guards the guard)', () => {
    expect(dockerfiles.length).toBeGreaterThanOrEqual(19);
  });

  it('all pin the same node base image by digest', () => {
    const bases = new Set<string>();
    for (const name of dockerfiles) {
      for (const line of read(`Dockerfiles/${name}`)
        .split('\n')
        .filter((l) => l.startsWith('FROM '))) {
        expect(line).toMatch(/^FROM\s+node:26-alpine3\.\d+@sha256:[0-9a-f]{64}/);
        bases.add(line.split(/\s+/)[1]);
      }
    }
    expect([...bases]).toHaveLength(1);
  });

  it.each(dockerfiles)('%s: runtime stage has no npm/npx/corepack and does not call npx', (name) => {
    const content = read(`Dockerfiles/${name}`);
    const final = lastStage(content);
    expect(final).toContain('rm -rf /usr/local/lib/node_modules/npm');
    expect(final).toContain('/usr/local/bin/npx');
    expect(final).toContain('/usr/local/bin/corepack');
    expect(final).not.toMatch(/\bnpx prisma/);
    expect(final).not.toMatch(/CMD .*\bnpx\b/);
    expect(final).not.toMatch(/CMD .*\bnpm\b/);
  });

  it.each(dockerfiles.filter((name) => 'Dockerfile.seed' !== name))(
    '%s: migrates with the local prisma binary',
    (name) => {
      expect(lastStage(read(`Dockerfiles/${name}`))).toContain('/app/node_modules/.bin/prisma migrate deploy');
    }
  );
});

describe('agent-provisioning image variants', () => {
  it('leaves aws-cli out of the default image', () => {
    expect(read('Dockerfiles/Dockerfile.agent-provisioning')).toContain('ARG INSTALL_AWS_CLI=false');
  });

  it('publishes an ECS variant built with aws-cli from the same Dockerfile', () => {
    const workflow = read('.github/workflows/continuous-delivery.yml');
    expect(workflow.match(/- agent-provisioning-ecs/g)).toHaveLength(2); // build and manifest matrices
    expect(workflow).toContain('INSTALL_AWS_CLI=true');
  });
});

describe('package.json', () => {
  const pkg = JSON.parse(read('package.json'));

  it('does not depend on the deprecated "fs" stub package', () => {
    expect(pkg.dependencies.fs).toBeUndefined();
  });

  it('keeps build-only tooling out of production dependencies', () => {
    expect(pkg.dependencies.rimraf).toBeUndefined();
    expect(pkg.devDependencies.rimraf).toBeDefined();
  });

  it.each(['websocket-driver', 'engine.io', 'ws', 'fast-xml-parser', 'follow-redirects', 'fast-uri', 'cross-spawn'])(
    'keeps a security override for %s',
    (name) => {
      expect(Object.keys(pkg.pnpm.overrides).some((key) => key === name || key.startsWith(`${name}@`))).toBe(true);
    }
  );
});

describe('startup dependency logging wiring', () => {
  const hasMain = (app: string): boolean => existsSync(join(ROOT, 'apps', app, 'src/main.ts'));
  const callsHealth = (app: string): boolean => read(`apps/${app}/src/main.ts`).includes('startMicroserviceHealth(');
  const withHealth = readdirSync(join(ROOT, 'apps')).filter(hasMain).filter(callsHealth);

  it('every NATS microservice calls startMicroserviceHealth', () => {
    expect(withHealth.length).toBeGreaterThanOrEqual(17);
  });

  it('agent-provisioning (no database) opts out of the database check', () => {
    expect(read('apps/agent-provisioning/src/main.ts')).toMatch(/startMicroserviceHealth\([^)]*database: false/);
  });

  it.each([
    ['organization', /keycloak: true/],
    ['organization', /storage: true/],
    ['user', /keycloak: true/],
    ['ecosystem', /keycloak: true/],
    ['utility', /storage: \['STOREOBJECT_BUCKET'\]/],
    ['issuance', /redis: true/],
    ['issuance', /storage: true/],
    ['notification', /redis: true/]
  ])('%s declares its dependency flags (%s)', (app, flag) => {
    expect(read(`apps/${app}/src/main.ts`)).toMatch(flag);
  });

  it('api-gateway logs its dependency status', () => {
    expect(read('apps/api-gateway/src/main.ts')).toContain("logDependencyStatus('api-gateway'");
  });
});
