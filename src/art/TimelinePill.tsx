import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { Pause, Play } from 'lucide-react';
import type { Timeline } from './timeline';

// Top-centre playback pill: play/pause plus a thumbless progress bar you can drag to scrub. Styled
// like the side panels; the bar is redrawn every animation frame straight from the timeline ref.
export function TimelinePill({ timeline }: { timeline: Timeline }) {
    const { min, max, live, playing, setPlaying } = timeline;
    const bar = useRef<HTMLDivElement>(null);
    const fill = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let frame = requestAnimationFrame(function draw() {
            const f = (live.current.time - min) / (max - min);
            fill.current!.style.transform = `scaleX(${f})`;
            bar.current!.setAttribute('aria-valuenow', String(Math.round(f * 100)));
            frame = requestAnimationFrame(draw);
        });
        return () => cancelAnimationFrame(frame);
    }, [live, min, max]);

    const seek = (fraction: number) => (live.current.time = min + Math.min(1, Math.max(0, fraction)) * (max - min));
    const seekTo = (e: PointerEvent) => {
        const r = bar.current!.getBoundingClientRect();
        seek((e.clientX - r.left) / r.width);
    };
    const onKey = (e: KeyboardEvent) => {
        const d = { ArrowLeft: -0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowUp: 0.01 }[e.key];
        if (d === undefined) return;
        e.preventDefault();
        seek((live.current.time - min) / (max - min) + d);
    };

    return (
        <div className='group fixed left-1/2 top-1.5 z-10 flex -translate-x-1/2 select-none flex-col items-center rounded-xl border border-white/5 bg-neutral-900/70 px-4 py-1.5 text-neutral-200 shadow-2xl shadow-black/40 backdrop-blur-md'>
            {/* Collapsed to just the bar; hovering the pill (or keyboard focus in it) opens a row for play/pause. */}
            <div className='grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-has-[:focus-visible]:grid-rows-[1fr] group-hover:grid-rows-[1fr] motion-reduce:transition-none'>
                <div className='flex min-h-0 justify-center overflow-hidden'>
                    <button
                        type='button'
                        aria-label={playing ? 'Pause' : 'Play'}
                        onClick={() => setPlaying(!playing)}
                        className='grid size-7 place-items-center rounded-full text-neutral-400 opacity-0 hover:bg-white/10 hover:text-neutral-100 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100'>
                        {playing ? <Pause className='size-3.5' /> : <Play className='size-3.5' />}
                    </button>
                </div>
            </div>
            <div
                ref={bar}
                role='slider'
                tabIndex={0}
                aria-label='Animation progress'
                aria-valuemin={0}
                aria-valuemax={100}
                onKeyDown={onKey}
                onPointerDown={e => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    live.current.scrubbing = true;
                    seekTo(e);
                }}
                onPointerMove={e => live.current.scrubbing && seekTo(e)}
                onPointerUp={() => (live.current.scrubbing = false)}
                onPointerCancel={() => (live.current.scrubbing = false)}
                className='flex h-3.5 w-28 cursor-pointer touch-none items-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-neutral-400 sm:w-40'>
                <div className='h-1 w-full overflow-hidden rounded-full bg-[#3b3b3b]'>
                    <div ref={fill} className='h-full w-full origin-left scale-x-0 rounded-full bg-neutral-200' />
                </div>
            </div>
        </div>
    );
}
