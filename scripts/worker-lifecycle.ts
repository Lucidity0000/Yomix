// Wllama 4.1 creates module worker URLs without revoking them on exit.
// Keep this confined to the bundled factory. Patching the page's Worker or
// URL globals would interfere with OCR, PDF rendering and other applications.
export const modelBundle = /[\\/]@wllama[\\/]wllama[\\/]esm[\\/]index\.js$/

export function workerLifetime(source: string) {
  const factory = 'return new Worker(workerURL, { type: "module" });'
  if (source.split(factory).length !== 2)
    throw new Error('Unrecognized Wllama worker factory. Check object URL cleanup before upgrading.')
  // Wait for the first response so engines that load the worker script
  // asynchronously can finish. Also cover aborted and failed startups.
  return source.replace(
    factory,
    `try {
      const worker = new Worker(workerURL, { type: "module" });
      const terminate = worker.terminate.bind(worker);
      const release = () => {
        worker.removeEventListener("message", release);
        worker.removeEventListener("error", release);
        URL.revokeObjectURL(workerURL);
        worker.terminate = terminate;
      };
      worker.addEventListener("message", release);
      worker.addEventListener("error", release);
      worker.terminate = () => {
        release();
        terminate();
      };
      return worker;
    } catch (error) {
      URL.revokeObjectURL(workerURL);
      throw error;
    }`,
  )
}
