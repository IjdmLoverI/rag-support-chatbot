import path from "node:path";
import type { Embedder } from "@/lib/embeddings/types";

export interface LocalEmbedderOptions {
  model: string;
  cacheDir: string;
  allowDownload: boolean;
}

type Extractor = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean },
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

/**
 * Sentence embeddings on the CPU with Transformers.js (ONNX Runtime). The quantized
 * all-MiniLM-L6-v2 is about 23 MB, downloads once into MODEL_CACHE_DIR and needs no API key.
 */
export class LocalEmbedder implements Embedder {
  readonly provider = "local" as const;
  readonly id: string;
  readonly dimensions = 384;
  readonly relevanceThreshold = 0.42;

  private constructor(
    private readonly extractor: Extractor,
    model: string,
  ) {
    this.id = `local:${model}:q8`;
  }

  static async load(options: LocalEmbedderOptions): Promise<LocalEmbedder> {
    const transformers = await import("@huggingface/transformers");
    transformers.env.cacheDir = path.resolve(options.cacheDir);
    transformers.env.allowRemoteModels = options.allowDownload;
    transformers.env.allowLocalModels = true;
    const extractor = (await transformers.pipeline("feature-extraction", options.model, {
      dtype: "q8",
    })) as unknown as Extractor;
    return new LocalEmbedder(extractor, options.model);
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const output = await this.extractor(texts, { pooling: "mean", normalize: true });
    const width = output.dims[output.dims.length - 1] ?? this.dimensions;
    const data = output.data instanceof Float32Array ? output.data : Float32Array.from(output.data);
    return texts.map((_, i) => data.slice(i * width, (i + 1) * width));
  }
}
