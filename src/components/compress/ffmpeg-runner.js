// Helpers for reliable FFmpeg jobs.
export async function execChecked(ffmpeg, args) {
  const exitCode = await ffmpeg.exec(args);
  if (exitCode !== 0) {
    throw new Error(`FFmpeg failed with exit code ${exitCode}`);
  }
}

export async function deleteJobFiles(ffmpeg, paths) {
  if (!ffmpeg) return;
  for (const path of new Set(paths.filter(Boolean))) {
    try {
      await ffmpeg.deleteFile(path);
    } catch (_) {
      // Files may not exist if processing failed.
    }
  }
}
