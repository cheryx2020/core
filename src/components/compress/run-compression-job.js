import { buildFFmpegArgs, buildGifArgs, getOutputFileName, getOutputMimeType } from './command-builder';
import { isGifFormat } from './ffmpeg-options';
import { execChecked, deleteJobFiles } from './ffmpeg-runner';

/** Run one conversion, releasing virtual files and listeners on every exit path. */
export async function runCompressionJob({ ffmpeg, file, fetchFile, options, onProgress, onLog, onCommands }) {
  const inputName = `input_${Date.now()}_${Math.random().toString(36).slice(2)}.${(file.name.split('.').pop() || 'mp4').replace(/[^a-z0-9]/gi, '') || 'mp4'}`;
  const outputName = getOutputFileName(inputName, options);
  const paths = [inputName, outputName];
  const progressHandler = ({ progress }) => onProgress?.(Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)));
  const logHandler = ({ message }) => onLog?.(message);
  ffmpeg.on('progress', progressHandler);
  ffmpeg.on('log', logHandler);
  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));
    let commands;
    if (isGifFormat(options.outputFormat)) {
      const { pass1, pass2, paletteFile } = buildGifArgs(inputName, outputName, options);
      paths.push(paletteFile);
      commands = [pass1, pass2];
    } else {
      commands = [buildFFmpegArgs(inputName, outputName, options)];
    }
    // Preview is emitted before the first FFmpeg command, including on failed jobs.
    if (onCommands) onCommands(commands);
    for (const args of commands) await execChecked(ffmpeg, args);
    const data = await ffmpeg.readFile(outputName);
    return { blob: new Blob([data], { type: getOutputMimeType(options) }), outputName, commands };
  } finally {
    try { await deleteJobFiles(ffmpeg, paths); } finally {
      ffmpeg.off('progress', progressHandler);
      ffmpeg.off('log', logHandler);
    }
  }
}
