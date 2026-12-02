import { loader } from "fumadocs-core/source";
import { docs } from "@/.source";

const mdxSource = docs.toFumadocsSource();
const rawFiles = mdxSource.files as unknown;

export const source = loader({
  baseUrl: "/",
  source: {
    files:
      typeof rawFiles === "function"
        ? (rawFiles as () => typeof mdxSource.files)()
        : mdxSource.files,
  },
});
