// A settled load must not keep Node alive until the timeout expires.
export function bounded<T>(load: Promise<T>, message: string, ms = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([load, timeout]).finally(() => clearTimeout(timer));
}

// Scope each cache to one app/data generation. Keys are validated public file paths.
export function recentJson(load: (file: string) => Promise<unknown>, limit: number) {
  const entries = new Map<string, Promise<unknown>>();
  return function read<T>(file: string): Promise<T> {
    let pending = entries.get(file);
    if (pending) entries.delete(file);
    else {
      pending = bounded(load(file), "load timeout").catch(error => {
        if (entries.get(file) === pending) entries.delete(file);
        throw error;
      });
    }
    entries.set(file, pending);
    if (entries.size > limit) entries.delete(entries.keys().next().value!);
    return pending as Promise<T>;
  };
}
