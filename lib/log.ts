// Logs de debug côté serveur (visibles avec : docker logs -f spotify-reco).
// Activés par défaut ; DEBUG_RECO=0 dans .env.local pour les couper.
const on = () => process.env.DEBUG_RECO !== "0";
const stamp = () => new Date().toISOString().slice(11, 23);

export function debug(scope: string, ...args: unknown[]) {
  if (on()) console.log(`${stamp()} [${scope}]`, ...args);
}
export function warn(scope: string, ...args: unknown[]) {
  console.warn(`${stamp()} [${scope}] ⚠`, ...args);
}

// Mesure la durée d'une promesse et la note dans les logs.
export async function timed<T>(scope: string, label: string, p: Promise<T>, summary?: (r: T) => string): Promise<T> {
  const t0 = Date.now();
  try {
    const r = await p;
    debug(scope, `${label} → ${summary ? summary(r) : "ok"} (${Date.now() - t0} ms)`);
    return r;
  } catch (e) {
    warn(scope, `${label} → échec après ${Date.now() - t0} ms :`, e instanceof Error ? e.message : e);
    throw e;
  }
}
