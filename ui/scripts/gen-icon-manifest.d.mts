export interface ManifestBuildStats {
  fileExtensions: number;
  fileNames: number;
  folderNames: number;
  bytes: number;
}

export interface ManifestBuildResult {
  body: string;
  stats: ManifestBuildStats;
}

export declare function buildManifest(
  bundledIds: Iterable<string>,
): ManifestBuildResult;
