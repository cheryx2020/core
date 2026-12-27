import { execChecked, deleteJobFiles } from './ffmpeg-runner';

describe('execChecked', () => {
  it('passes arguments and accepts a successful exit code', async () => {
    const ffmpeg = { exec: jest.fn().mockResolvedValue(0) };
    await expect(execChecked(ffmpeg, ['-i', 'input.mp4'])).resolves.toBeUndefined();
    expect(ffmpeg.exec).toHaveBeenCalledWith(['-i', 'input.mp4']);
  });

  it('rejects a non-zero exit code', async () => {
    const ffmpeg = { exec: jest.fn().mockResolvedValue(1) };
    await expect(execChecked(ffmpeg, ['-i', 'bad.mp4'])).rejects.toThrow('FFmpeg failed with exit code 1');
  });

  it('propagates execution errors', async () => {
    const ffmpeg = { exec: jest.fn().mockRejectedValue(new Error('worker failed')) };
    await expect(execChecked(ffmpeg, [])).rejects.toThrow('worker failed');
  });
});

describe('deleteJobFiles', () => {
  it('deletes each unique non-empty path', async () => {
    const ffmpeg = { deleteFile: jest.fn().mockResolvedValue(undefined) };
    await deleteJobFiles(ffmpeg, ['input.mp4', '', 'input.mp4', null, 'output.mp4']);
    expect(ffmpeg.deleteFile.mock.calls).toEqual([['input.mp4'], ['output.mp4']]);
  });

  it('continues cleanup after an individual deletion fails', async () => {
    const ffmpeg = { deleteFile: jest.fn().mockRejectedValueOnce(new Error('missing')).mockResolvedValue(undefined) };
    await expect(deleteJobFiles(ffmpeg, ['missing', 'output.mp4'])).resolves.toBeUndefined();
    expect(ffmpeg.deleteFile).toHaveBeenCalledTimes(2);
  });

  it('does nothing without an FFmpeg instance', async () => {
    await expect(deleteJobFiles(null, ['input.mp4'])).resolves.toBeUndefined();
  });
});
