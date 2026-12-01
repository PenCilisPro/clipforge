/**
 * Demo mode: run the dashboard with no Firebase project and no backend.
 *
 * Enabled with NEXT_PUBLIC_DEMO_MODE=1 (dev only; see README). A fake signed-in
 * user, in-memory fixture projects/clips/jobs, and a stub for every apiFetch
 * route the dashboard reads. Writes are accepted and forgotten. Used for
 * local UI work and screenshots; never enable it in a deployed build.
 */

// Hard-off in production builds so a stray env var can never ship a fake login.
export const DEMO_MODE =
  process.env.NEXT_PUBLIC_DEMO_MODE === "1" && process.env.NODE_ENV !== "production";

export const demoUser = {
  uid: "demo-user",
  email: "demo@clipforge.local",
  displayName: "Demo Clipper",
  photoURL: null,
  async getIdToken() {
    return "demo-token";
  },
  async getIdTokenResult() {
    return { claims: {} as Record<string, unknown> };
  },
};

/** Stand-in for the Firebase Auth instance. firebase/auth's modular
 *  onAuthStateChanged(auth, cb) delegates to auth.onAuthStateChanged(cb). */
export const demoAuth = {
  currentUser: demoUser,
  onAuthStateChanged(cb: (u: typeof demoUser | null) => void) {
    const t = setTimeout(() => cb(demoUser), 0);
    return () => clearTimeout(t);
  },
};

const load = () => import("@/lib/demo-data");

/** supabase-js style builder; records the chain, runs it on await. */
export function demoFrom(table: string) {
  const calls: [string, unknown[]][] = [];
  const chain = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "then") {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return (ok?: (v: any) => any, bad?: (e: any) => any) =>
            load()
              .then(({ DemoQuery }) => {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const q: any = new DemoQuery(table);
                for (const [name, args] of calls) q[name](...args);
                return q.run();
              })
              .then(ok, bad);
        }
        return (...args: unknown[]) => {
          calls.push([prop, args]);
          return chain;
        };
      },
    }
  );
  return chain;
}

export function demoChannel() {
  return {
    on() {
      return this;
    },
    subscribe() {
      return this;
    },
    remove() {
      return Promise.resolve("ok");
    },
  };
}

/** Stub responses for apiFetch. Unknown writes succeed with an empty body. */
export async function demoApi(path: string, method = "GET"): Promise<unknown> {
  return (await load()).handleDemoApi(path, method);
}
