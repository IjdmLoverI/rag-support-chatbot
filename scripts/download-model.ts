/**
 * Downloads the local embedding model into MODEL_CACHE_DIR (about 23 MB) and checks that it runs.
 * Optional: the app downloads it on first use, but doing it up front keeps the first upload fast.
 */
import { loadConfig } from "@/lib/config";
import { LocalEmbedder } from "@/lib/embeddings/local";

const config = loadConfig();
const started = Date.now();
const embedder = await LocalEmbedder.load({
  model: config.EMBEDDINGS_MODEL,
  cacheDir: config.MODEL_CACHE_DIR,
  allowDownload: true,
});
const [vector] = await embedder.embed(["How long does a full charge take?"]);
console.log(`${embedder.id} ready in ${Date.now() - started} ms, ${vector?.length ?? 0} dimensions, cache: ${config.MODEL_CACHE_DIR}`);
