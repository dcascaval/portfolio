import { useContext, useMemo, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { AnyParams } from './params';
import { ParamPanel } from './ParamPanel';
import { InfoPanel } from './InfoPanel';
import { ART_BACKGROUND, ArtSceneMetaContext, type ArtInfo } from './meta';

type Vec3 = [number, number, number];

export type ArtSceneProps = {
    children: ReactNode;
    // From `useParams(schema)`; omit for a scene without controls.
    params?: AnyParams;
    // Camera. Rhino convention: Z up. Defaults look at the origin from the south-east, above.
    cameraPosition?: Vec3;
    target?: Vec3;
    fov?: number;
    // Any CSS background (colour or gradient), painted behind a transparent canvas so it doesn't
    // move with the camera. Defaults to the shared top-to-bottom grey gradient.
    background?: string;
    // Info panel header; defaults to the registry entry.
    title?: string;
    description?: string;
    // Info panel body.
    info?: ArtInfo;
};

// Fullscreen canvas + orbit controls + parameter panel (left) + info panel (right). Scene content goes in `children` and
// renders inside the r3f Canvas; use the generic components from `./r3f`.
export function ArtScene({
    children,
    params,
    cameraPosition = [20, -26, 17],
    target = [0, 0, 0],
    fov = 35,
    background = ART_BACKGROUND,
    title,
    description,
    info,
}: ArtSceneProps) {
    const meta = useContext(ArtSceneMetaContext);
    // Stable identity so a re-render (e.g. a param change) doesn't snap a panned target back.
    const orbitTarget = useMemo<Vec3>(() => [target[0], target[1], target[2]], [target[0], target[1], target[2]]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div className='fixed inset-0 h-[100dvh] w-screen touch-none overflow-hidden' style={{ background }}>
            <Canvas
                flat // no tone mapping: colours should match the GH preview
                dpr={[1, 2]}
                gl={{ antialias: true, alpha: true }}
                camera={{ position: cameraPosition, up: [0, 0, 1], fov, near: 0.05, far: 5000 }}>
                <ambientLight intensity={1.2} />
                <directionalLight position={[5, -8, 12]} intensity={1.8} />
                <directionalLight position={[-6, 4, -3]} intensity={0.4} />
                <OrbitControls makeDefault enableDamping={false} zoomToCursor zoomSpeed={1.5} target={orbitTarget} />
                {children}
            </Canvas>
            <ParamPanel params={params} />
            <InfoPanel title={title ?? meta?.title} description={description ?? meta?.description} info={info} />
        </div>
    );
}
