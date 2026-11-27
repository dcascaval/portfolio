import { useEffect, useState } from 'react';
import { binaryVisualization, byteRange, BINARY_VISUALIZATION_DEFAULTS as D } from '@lib/scenes/binaryVisualization';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, fileBlob, useParams, type ParamValues } from '../params';
import { Boxes } from '../r3f';

// Binary Visualization (August 2019). Defaults are the slider values saved in binviz.gh, except the window:
// the file was a Firefox installer read from IDX = 1 (which wraps to the start) for 1% of its length.
// 1% of the 10 KB default file is about 100 points, so the window here covers the whole file, and the
// cap is 50 kB (saved: 10,000 bytes), up to 1 MB. Points are flat-coloured cubes rather than lit spheres.

const schema = defineParams([
    { key: 'file', label: 'File', kind: 'file', default: '/binary-visualization/binviz', tooltip: 'Any file. Drop one anywhere on the page, or click to choose one. It is read locally, and only the window of bytes below is loaded, so large files are fine. The default is this piece compiled to a 10 KB Linux executable.' },
    { key: 'start', label: 'Window start', kind: 'number', min: 0, max: 1, default: 0, tooltip: 'Where the window of bytes begins, as a fraction of the file. A window running past the end wraps to the start.' },
    { key: 'span', label: 'Window span', kind: 'number', min: 0, max: 1, default: 1, tooltip: 'Length of the window as a fraction of the file, up to the byte cap.' },
    { key: 'maxBytes', label: 'Byte cap', kind: 'int', min: 100, max: 1_000_000, default: 50_000, tooltip: 'At most this many bytes (and points) are read, up to 1 MB. The original capped it at 10,000.' },
    { key: 'window', label: 'Repetition window', kind: 'int', min: 2, max: 100, default: D.window, tooltip: 'How many bytes after each byte are looked at to score how repetitive the data is there.' },
    { key: 'ceiling', label: 'Brightness ceiling', kind: 'number', min: 1, max: 40, default: D.ceiling, tooltip: 'Repetition score that maps to white. Runs of one value score 0 (black); bytes that each recur a few times in the window score highest.' },
    { key: 'radius', label: 'Point size', kind: 'number', min: 0.2, max: 3, default: D.radius, tooltip: 'Half the edge of each point’s cube, in byte units (the whole cloud is 256 wide). The original drew spheres of this radius.' },
]);

type Values = ParamValues<typeof schema>;

const INFO: ArtInfo = [
    "This piece is inspired by Christopher Domas (xoreaxeaxeax)'s `..cantor.dust..` dynamic binary visualization project, in turn inspired by Aldo Cortesi's binary visualization using space-filling curves (https://corte.si/posts/visualisation/binvis/).",
    'Every byte of a file becomes a point. Each point is a three-byte sequence, byte i sits at (b[i], b[i+1], b[i+2]) in a cube 256 units wide. Each point is shaded by a score over the next w bytes: for every byte in that window, take the share p of the window holding its value, and sum -p·ln p. A run of one value scores 0 (black), all-different bytes score ln w, and the score peaks where values repeat a few times each.',
    {
        code: `for s in 0 .. n:
  win = bytes[s .. s + w]     // wraps
  c = histogram(win)
  score[s] = -Σ (c[b]/w)·ln(c[b]/w)
             over b in win
lum = ease(score / ceiling)
colour = hsl(0, 1, lum)`,
    },
    'Drop any file on the page to see its bytes. Only the window is read from disk.',
];

const CENTER: [number, number, number] = [127.5, 127.5, 127.5];
const CAMERA: [number, number, number] = [610, -330, 450];

export default function BinaryVisualization() {
    const params = useParams(schema);
    const v = params.values;
    const bytes = useByteWindow(v);
    return (
        <ArtScene params={params} info={INFO} cameraPosition={CAMERA} target={CENTER} fov={35}>
            {bytes && <Cloud bytes={bytes} v={v} />}
        </ArtScene>
    );
}

function Cloud({ bytes, v }: { bytes: Uint8Array; v: Values }) {
    const { points, colors } = binaryVisualization(bytes, { window: v.window, ceiling: v.ceiling });
    return <Boxes centers={points} size={v.radius * 2} colors={colors} shaded={false} />;
}

// The window of bytes the sliders select, read from the file without loading the rest of it.
function useByteWindow({ file, start, span, maxBytes }: Values) {
    const [bytes, setBytes] = useState<Uint8Array>();
    useEffect(() => {
        let live = true;
        (async () => {
            const blob = await fileBlob(file);
            const size = blob.size;
            const { offset, count } = byteRange(size, start, span, maxBytes);
            const from = offset % size;
            const head = blob.slice(from, Math.min(from + count, size));
            const tail = blob.slice(0, Math.max(0, from + count - size));
            const out = new Uint8Array(await new Blob([head, tail]).arrayBuffer());
            if (live) setBytes(out);
        })();
        return () => void (live = false);
    }, [file, start, span, maxBytes]);
    return bytes;
}
