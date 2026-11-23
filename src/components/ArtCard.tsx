import type { ArtSceneEntry } from '@/art/registry';
import { artPath } from '@/art/registry';
import { ART_BACKGROUND } from '@/art/meta';
import { linkTo } from '@/navigate';

// Home page card for an art piece: thumbnail (or the piece's background until one exists), title and
// subtitle. Opens the piece in place; the art tab has already preloaded its chunk.
export const ArtCard = ({ scene }: { scene: ArtSceneEntry }) => (
    <a
        href={artPath(scene.name)}
        onClick={linkTo(artPath(scene.name))}
        onPointerEnter={() => scene.load()}
        className='group block rounded-2xl bg-surface p-4 outline-none transition-colors duration-150 ease-out hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-ring md:p-5'>
        <div className='grid aspect-[1660/1445] place-items-center overflow-hidden rounded-xl' style={{ background: scene.background ?? ART_BACKGROUND }}>
            {scene.thumbnail ? (
                <img src={scene.thumbnail} alt='' width={720} height={627} loading='lazy' decoding='async' className='size-full object-cover' />
            ) : (
                <span className='text-xs tracking-wide text-neutral-500'>{scene.title}</span>
            )}
        </div>
        <div className='mt-3 px-1'>
            <h2 className='text-base font-semibold tracking-tight'>{scene.title}</h2>
            <p className='mt-0.5 text-sm text-muted-foreground'>{scene.description}</p>
        </div>
    </a>
);
