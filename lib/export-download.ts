export type ExportAssetKind = 'pptx' | 'video';

export interface ExportAssetSpec {
  kind: ExportAssetKind;
  apiPath: string;
  downloadName: string;
  mimeType: string;
}

export const EXPORT_ASSET_SPECS: Record<ExportAssetKind, ExportAssetSpec> = {
  pptx: {
    kind: 'pptx',
    apiPath: '/api/exports/pptx?download=1',
    downloadName: 'Nexus_运营工作台汇报.pptx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  video: {
    kind: 'video',
    apiPath: '/api/exports/video?download=1',
    downloadName: 'Nexus_汇报演示视频.mp4',
    mimeType: 'video/mp4',
  },
};

export function verifyExportBinaryHeader(
  kind: ExportAssetKind,
  bytes: Uint8Array
): { ok: true } | { ok: false; reason: string } {
  if (bytes.length < 12) {
    return {
      ok: false,
      reason: '返回内容过短，疑似网络中断或代理拦截，未保存损坏文件。',
    };
  }

  // Detect accidental HTML error/auth pages saved as binary
  const headAscii = String.fromCharCode(...bytes.slice(0, 16)).trim().toLowerCase();
  if (headAscii.startsWith('<!doctype') || headAscii.startsWith('<html')) {
    return {
      ok: false,
      reason: '服务端或代理返回了网页错误页而非文件本体，请刷新页面确认网络/代理正常后重试。',
    };
  }

  if (kind === 'pptx') {
    // PPTX is an OOXML ZIP archive: starts with PK\x03\x04
    const isZip =
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
    if (!isZip) {
      return {
        ok: false,
        reason: 'PPT 文件头校验未通过（非标准 .pptx 压缩包结构），已阻止保存损坏文件。',
      };
    }
    return { ok: true };
  }

  // MP4 ISO Base Media: bytes 4..7 must be 'ftyp'
  const isMp4 =
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70;
  if (!isMp4) {
    return {
      ok: false,
      reason: '视频文件头校验未通过（非标准 MP4 容器），已阻止保存损坏文件。',
    };
  }
  return { ok: true };
}
