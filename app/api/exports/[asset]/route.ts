import fs from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ExportAssetMeta {
  diskFile: string;
  asciiFallbackName: string;
  utf8DownloadName: string;
  contentType: string;
}

const EXPORT_ASSETS: Record<string, ExportAssetMeta> = {
  pptx: {
    diskFile: 'nexus-report-deck.pptx',
    asciiFallbackName: 'Nexus_Report_Deck.pptx',
    utf8DownloadName: 'Nexus_运营工作台汇报.pptx',
    contentType:
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  video: {
    diskFile: 'nexus-demo-2k.mp4',
    asciiFallbackName: 'Nexus_Demo_Video_2K.mp4',
    utf8DownloadName: 'Nexus_汇报演示视频.mp4',
    contentType: 'video/mp4',
  },
  poster: {
    diskFile: 'nexus-video-poster.png',
    asciiFallbackName: 'Nexus_Video_Poster.png',
    utf8DownloadName: 'Nexus_视频封面.png',
    contentType: 'image/png',
  },
};

function resolveExportPath(diskFile: string): string {
  const candidates = [
    path.join(process.cwd(), 'public', 'exports', diskFile),
    path.join(process.cwd(), '..', 'public', 'exports', diskFile),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function buildContentDisposition(asset: ExportAssetMeta, asAttachment: boolean): string {
  const mode = asAttachment ? 'attachment' : 'inline';
  const encoded = encodeURIComponent(asset.utf8DownloadName);
  return `${mode}; filename="${asset.asciiFallbackName}"; filename*=UTF-8''${encoded}`;
}

function nodeStreamToWebStream(stream: fs.ReadStream): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      stream.on('data', (chunk: string | Buffer) => {
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      });
      stream.on('end', () => {
        controller.close();
      });
      stream.on('error', (err) => {
        controller.error(err);
      });
    },
    cancel() {
      stream.destroy();
    },
  });
}

function parseSingleByteRange(
  rangeHeader: string,
  totalSize: number
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  let start = 0;
  let end = totalSize - 1;

  if (!rawStart && rawEnd) {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalSize - suffixLen);
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : totalSize - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end >= totalSize ||
    start > end
  ) {
    return null;
  }
  return { start, end };
}

async function handleExportRequest(
  request: NextRequest,
  context: { params: Promise<{ asset: string }> },
  headOnly: boolean
) {
  const { asset: key } = await context.params;
  const meta = EXPORT_ASSETS[key];
  if (!meta) {
    return NextResponse.json(
      { error: '未找到对应的汇报资料资源。' },
      { status: 404 }
    );
  }

  const filePath = resolveExportPath(meta.diskFile);
  let fileStat: fs.Stats;
  try {
    fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      return NextResponse.json({ error: '目标文件不可读取。' }, { status: 404 });
    }
  } catch {
    return NextResponse.json(
      { error: '汇报资料文件不存在，请联系管理员重新生成。' },
      { status: 404 }
    );
  }

  const totalSize = fileStat.size;
  const asAttachment = request.nextUrl.searchParams.get('download') === '1';

  const baseHeaders: Record<string, string> = {
    'Content-Type': meta.contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': buildContentDisposition(meta, asAttachment),
    'Cache-Control': 'public, max-age=300',
  };

  const rangeHeader = request.headers.get('range');
  if (rangeHeader && !asAttachment) {
    const parsed = parseSingleByteRange(rangeHeader, totalSize);
    if (!parsed) {
      return new NextResponse(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${totalSize}`,
        },
      });
    }
    const chunkSize = parsed.end - parsed.start + 1;
    const headers = {
      ...baseHeaders,
      'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
      'Content-Length': String(chunkSize),
    };
    if (headOnly) {
      return new NextResponse(null, { status: 206, headers });
    }
    const stream = fs.createReadStream(filePath, {
      start: parsed.start,
      end: parsed.end,
    });
    return new NextResponse(nodeStreamToWebStream(stream), {
      status: 206,
      headers,
    });
  }

  const headers = {
    ...baseHeaders,
    'Content-Length': String(totalSize),
  };

  if (headOnly) {
    return new NextResponse(null, { status: 200, headers });
  }

  const stream = fs.createReadStream(filePath);
  return new NextResponse(nodeStreamToWebStream(stream), {
    status: 200,
    headers,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ asset: string }> }
) {
  return handleExportRequest(request, context, false);
}

export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ asset: string }> }
) {
  return handleExportRequest(request, context, true);
}
