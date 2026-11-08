import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { CodeXml, FileText, Globe, LucideIcon, Zap } from 'lucide-react';

export type LinkKind = 'paper' | 'app' | 'site' | 'code';

const LINK_ICONS: Record<LinkKind, LucideIcon | undefined> = { paper: FileText, app: Zap, site: undefined, code: CodeXml };

export type ProjectLink = { href: string; label: string; kind: LinkKind };

type ProjectProps = {
    title: string;
    year?: string;
    description: string;
    link?: ProjectLink;
    image?: ReactNode;
    children: ReactNode;
};

// Collapsed preview: exactly PREVIEW_LINES lines of body text (0.9375rem * leading 1.625).
// Fixed in CSS units so SSR and every card/viewport match.
const PREVIEW_LINES = 3;
const BODY_LINE_REM = 0.9375 * 1.625;
const PREVIEW_HEIGHT = `${PREVIEW_LINES * BODY_LINE_REM}rem`;

export const Project = ({ title, year, description, link, image, children }: ProjectProps) => {
    const [expanded, setExpanded] = useState(false);
    const [full, setFull] = useState<number | null>(null);
    const detailsRef = useRef<HTMLDivElement>(null);
    const innerRef = useRef<HTMLDivElement>(null);
    const id = useId();

    // `inert` keeps collapsed links out of tab order and click-through; React 18 lacks the prop.
    useEffect(() => {
        const el = detailsRef.current;
        if (!el) return;
        if (expanded) el.removeAttribute('inert');
        else el.setAttribute('inert', '');
    }, [expanded]);

    // Track full content height so expand can animate to an exact value.
    useEffect(() => {
        const inner = innerRef.current;
        if (!inner) return;
        const measure = () => setFull(inner.scrollHeight);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(inner);
        return () => ro.disconnect();
    }, []);

    // Enable transitions only after the first measurement, so load doesn't animate.
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (full === null || ready) return;
        const raf = requestAnimationFrame(() => setReady(true));
        return () => cancelAnimationFrame(raf);
    }, [full, ready]);

    const height = expanded ? (full ?? undefined) : PREVIEW_HEIGHT;

    return (
        <article
            data-expanded={expanded}
            data-ready={ready}
            onClick={() => !expanded && setExpanded(true)}
            className='project-card rounded-2xl bg-surface pb-5'>
            {/* Header: title button stretches over the whole region via ::after. */}
            <div className='project-header relative rounded-2xl p-4 pb-3 md:p-5 md:pb-3'>
                <div className='flex items-baseline justify-between gap-4 px-1'>
                    <h2 className='text-base font-semibold tracking-tight'>
                        <button
                            type='button'
                            aria-expanded={expanded}
                            aria-controls={id}
                            onClick={e => {
                                e.stopPropagation();
                                setExpanded(v => !v);
                            }}
                            className='cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-1 focus-visible:after:ring-ring'>
                            {title}
                        </button>
                    </h2>
                    {year && <span className='shrink-0 text-base text-muted-foreground'>{year}</span>}
                </div>
                <div className='mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-2 px-1'>
                    <p className='text-sm text-muted-foreground'>{description}</p>
                    {link && <LinkButton {...link} />}
                </div>
                {image && (
                    <div className='mt-4 overflow-hidden rounded-xl [&_img]:h-auto [&_img]:w-full [&_video]:h-auto [&_video]:w-full'>{image}</div>
                )}
            </div>

            <div id={id} ref={detailsRef} className='project-details' style={{ height }}>
                <div ref={innerRef} className='px-5 text-[0.9375rem] leading-relaxed md:px-6'>
                    {children}
                </div>
            </div>
        </article>
    );
};

// Sits above the header's ::after click target so it doesn't toggle the card.
const LinkButton = ({ href, label, kind }: ProjectLink) => {
    const Icon = LINK_ICONS[kind];
    return (
        <a
            href={href}
            target='_blank'
            rel='noreferrer'
            onClick={e => e.stopPropagation()}
            className='relative z-10 inline-flex h-7 items-center gap-1.5 rounded-full border bg-background px-2.5 text-xs font-medium text-foreground transition-[background-color,transform] duration-150 ease-out hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:scale-[0.97] motion-reduce:active:scale-100'>
            {Icon && <Icon aria-hidden className='h-3.5 w-3.5' strokeWidth={2} />}
            {label}
        </a>
    );
};

export const P = ({ children }: { children: ReactNode }) => <div className='mb-4 last:mb-0'>{children}</div>;

type LProps = {
    href: string;
    children: ReactNode;
};

export const L = ({ href, children }: LProps) => (
    <a
        href={href}
        target='_blank'
        rel='noreferrer'
        className='underline decoration-faint decoration-1 underline-offset-[3px] transition-[text-decoration-color] duration-150 ease-out hover:decoration-foreground'>
        {children}
    </a>
);
