import { runCompressionJob } from './run-compression-job';
import { DEFAULT_OPTIONS } from './ffmpeg-options';

const options = { ...DEFAULT_OPTIONS, outputFormat: 'mp4', overwrite: true };
const file = { name: 'sample.mp4' };
function makeFFmpeg(exitCode = 0) {
  return { on: jest.fn(), off: jest.fn(), writeFile: jest.fn().mockResolvedValue(), exec: jest.fn().mockResolvedValue(exitCode), readFile: jest.fn().mockResolvedValue(new Uint8Array([1, 2])), deleteFile: jest.fn().mockResolvedValue() };
}

describe('runCompressionJob', () => {
  it('returns a blob and cleans up virtual files and listeners', async () => {
    const ffmpeg = makeFFmpeg();
    const result = await runCompressionJob({ ffmpeg, file, fetchFile: async () => new Uint8Array([1]), options });
    expect(result.blob).toBeInstanceOf(Blob);
    expect(ffmpeg.deleteFile).toHaveBeenCalledTimes(2);
    expect(ffmpeg.off).toHaveBeenCalledTimes(2);
  });
  it('cleans up and rejects non-zero exit codes', async () => {
    const ffmpeg = makeFFmpeg(1);
    await expect(runCompressionJob({ ffmpeg, file, fetchFile: async () => new Uint8Array([1]), options })).rejects.toThrow('exit code 1');
    expect(ffmpeg.deleteFile).toHaveBeenCalledTimes(2);
    expect(ffmpeg.off).toHaveBeenCalledTimes(2);
  });
  it('cleans up after input loading fails', async () => {
    const ffmpeg = makeFFmpeg();
    await expect(runCompressionJob({ ffmpeg, file, fetchFile: async () => { throw new Error('read failed'); }, options })).rejects.toThrow('read failed');
    expect(ffmpeg.off).toHaveBeenCalledTimes(2);
  });
});
