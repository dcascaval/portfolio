import { ReactNode, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';

export type Role = { title: string; dates: string };

export type TimelineEntry = {
    organization: ReactNode;
    roles: Role[]; // newest first
    children: ReactNode;
};

// Entry becomes "current" once its top crosses this fraction of the viewport.
const ANCHOR = 0.4;

export const Timeline = ({ entries }: { entries: TimelineEntry[] }) => {
    const [active, setActive] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);
    const lineRef = useRef<HTMLDivElement>(null);
    const fillRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
    const nodeRefs = useRef<(HTMLSpanElement | null)[]>([]);

    useEffect(() => {
        let raf = 0;

        const nodeCenter = (i: number) => {
            const n = nodeRefs.current[i];
            const list = listRef.current;
            if (!n || !list) return 0;
            return n.getBoundingClientRect().top - list.getBoundingClientRect().top + n.offsetHeight / 2;
        };

        const update = () => {
            raf = 0;
            const items = itemRefs.current;
            const anchor = window.innerHeight * ANCHOR;
            let idx = 0;
            items.forEach((el, i) => {
                if (el && el.getBoundingClientRect().top <= anchor) idx = i;
            });
            const doc = document.documentElement;
            if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
                idx = items.length - 1;
            }
            setActive(idx);

            // Line spans first node -> last node; fill reaches the active node.
            const first = nodeCenter(0);
            const last = nodeCenter(items.length - 1);
            const span = Math.max(last - first, 1);
            if (lineRef.current) {
                lineRef.current.style.top = `${first}px`;
                lineRef.current.style.height = `${span}px`;
            }
            if (fillRef.current) {
                const p = (nodeCenter(idx) - first) / span;
                fillRef.current.style.transform = `scaleY(${p})`;
            }
        };

        const schedule = () => {
            if (!raf) raf = requestAnimationFrame(update);
        };

        update();
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
        };
    }, [entries.length]);

    return (
        <div ref={listRef} className='relative'>
            {/* Rail: centered in the left column. */}
            <div
                ref={lineRef}
                aria-hidden
                className='absolute left-[calc(1rem-1px)] w-0.5 rounded-full bg-border md:left-[calc(1.5rem-1px)]'
                style={{ top: 0, height: 0 }}>
                <div
                    ref={fillRef}
                    className='h-full w-full origin-top rounded-full bg-foreground transition-transform ease-out [transition-duration:400ms] motion-reduce:transition-none'
                    style={{ transform: 'scaleY(0)' }}
                />
            </div>

            <ol>
                {entries.map((entry, i) => {
                    const isActive = i === active;
                    const reached = i <= active;
                    return (
                        <li
                            key={i}
                            ref={el => (itemRefs.current[i] = el)}
                            aria-current={isActive ? 'step' : undefined}
                            className='grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4 pb-16 last:pb-0 md:grid-cols-[3rem_minmax(0,1fr)] md:gap-x-6'>
                            {/* Dot centered between the company line (28px) and first title line (20px, 4px gap): y=28. */}
                            <div className='flex justify-center pt-[21px]' aria-hidden>
                                <span
                                    ref={el => (nodeRefs.current[i] = el)}
                                    className={clsx(
                                        'relative z-10 block h-3.5 w-3.5 rounded-full border-2 transition-[background-color,border-color,transform] duration-300 ease-out motion-reduce:transition-colors',
                                        reached ? 'border-foreground bg-foreground' : 'border-faint bg-background'
                                    )}
                                />
                            </div>

                            <div className={clsx('transition-opacity duration-300', isActive ? 'opacity-100' : 'opacity-40')}>
                                <h2 className='text-lg font-semibold tracking-tight'>{entry.organization}</h2>
                                <ul className='mt-1 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-x-6 gap-y-0.5 text-sm'>
                                    {entry.roles.map((role, j) => (
                                        <li key={role.title} className='contents'>
                                            <span className={clsx(j === 0 ? 'font-medium' : 'text-muted-foreground')}>{role.title}</span>
                                            <span className='text-right text-muted-foreground'>{role.dates}</span>
                                        </li>
                                    ))}
                                </ul>
                                <div className='mt-5 text-[0.9375rem] leading-relaxed'>{entry.children}</div>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
};
