import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react';

// Playback state for an animated scene, shown as the top-centre pill (TimelinePill). Time lives in a
// ref so the scene's useFrame can advance it and the pill can draw it every frame without React
// re-renders; only play/pause is React state.
//
//   const timeline = useTimeline(0, 3);
//   <ArtScene timeline={timeline}>...</ArtScene>
//   useFrame((_, dt) => { tick(timeline, dt, speed); draw(timeline.live.current.time); });

export type Timeline = {
    min: number;
    max: number;
    live: MutableRefObject<{ time: number; playing: boolean; scrubbing: boolean }>;
    playing: boolean;
    setPlaying(playing: boolean): void;
};

export function useTimeline(min: number, max: number, start = min): Timeline {
    const live = useRef({ time: start, playing: true, scrubbing: false });
    const [playing, setState] = useState(true);
    const setPlaying = useCallback((p: boolean) => {
        live.current.playing = p;
        setState(p);
    }, []);
    return useMemo(() => ({ min, max, live, playing, setPlaying }), [min, max, playing, setPlaying]);
}

// Advance by dt·speed, wrapping past `max` back to `min`. Returns the step taken (0 while paused or
// while the bar is being dragged).
export function tick(t: Timeline, dt: number, speed: number): number {
    const s = t.live.current;
    if (!s.playing || s.scrubbing || speed <= 0) return 0;
    const step = Math.min(dt, 0.1) * speed;
    s.time += step;
    if (s.time > t.max) s.time = t.min + (s.time - t.max);
    return step;
}
