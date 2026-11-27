import { useEffect, useState } from "react";
import clsx from "clsx";

import { Profile } from "@/components/Profile";
import { projects } from "@/content/projects";
import { resumes } from "@/content/resume";
import { ArtCard } from "@/components/ArtCard";
import { artScenes, preloadArtScenes } from "@/art/registry";
import { linkTo, TAB_PATHS, titleFor, type Tab } from "@/navigate";

const FADE_MS = 150;

export default function App({
  initialTab = "projects",
}: {
  initialTab?: Tab;
}) {
  const [page, setPage] = useState<Tab>(initialTab);
  const [fade, setFade] = useState(false);

  const transition = (target: Tab) => {
    if (target === page) return;
    setFade(true);
    setTimeout(() => {
      setPage(target);
      history.pushState(null, "", TAB_PATHS[target]);
      document.title = titleFor(TAB_PATHS[target]);
      window.scrollTo({ top: 0 });
      requestAnimationFrame(() => setFade(false));
    }, FADE_MS);
  };

  // Opening the Art tab fetches three.js, r3f and the scene chunks in the background.
  useEffect(() => {
    if (page === "art") preloadArtScenes();
  }, [page]);

  const tab = (target: Tab, label: string) => (
    <a
      href={TAB_PATHS[target]}
      onClick={linkTo(TAB_PATHS[target], () => transition(target))}
      aria-current={page === target ? "page" : undefined}
      className={clsx(
        "rounded-md px-2 py-1 text-base transition-[color,background-color,transform] duration-150 ease-out hover:bg-surface active:scale-[0.97] motion-reduce:active:scale-100",
        page === target
          ? "text-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </a>
  );

  return (
    <main className="flex min-h-screen flex-col items-center px-4 pb-24 md:px-8">
      <nav className="flex w-full max-w-3xl flex-col-reverse justify-between gap-6 py-10 md:flex-row md:items-end">
        <div className="-ml-2 flex items-end gap-1">
          {tab("projects", "Projects")}
          {tab("resume", "Resume")}
          {tab("art", "Art")}
        </div>
        <Profile />
      </nav>

      <section
        className={clsx(
          "w-full max-w-3xl transition-opacity duration-150 ease-out",
          fade && "opacity-0",
        )}
      >
        {page === "projects" && (
          <div className="flex flex-col gap-4">{projects}</div>
        )}
        {page === "resume" && resumes}
        {page === "art" && (
          <>
            <p className="mb-8 max-w-2xl px-1 text-[0.9375rem] leading-relaxed text-muted-foreground">
              I have always been fascinated with the underlying logic that goes into shaping the world around us. This has led to experimenting with code and algorithms, implementing them visually and making the implicit geometry underneath concrete. Most of these pieces were originally developed using Grasshopper3D when I was in college, visualizing some of the concepts and algorithms I was learning at the time. They are ported here to run natively and interactively on the web. Each comes with a description of the core logic and has a few live-editable parameters.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {[...artScenes.values()].map((scene) => (
                <ArtCard key={scene.name} scene={scene} />
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
