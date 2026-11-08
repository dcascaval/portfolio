import { useState } from "react";
import clsx from "clsx";

import { Profile } from "@/components/Profile";
import { projects } from "@/content/projects";
import { resumes } from "@/content/resume";

type PageType = "projects" | "resume";

const FADE_MS = 150;

export default function App() {
  const [page, setPage] = useState<PageType>("projects");
  const [fade, setFade] = useState(false);

  const transition = (target: PageType) => {
    if (target === page) return;
    setFade(true);
    setTimeout(() => {
      setPage(target);
      window.scrollTo({ top: 0 });
      requestAnimationFrame(() => setFade(false));
    }, FADE_MS);
  };

  const tab = (target: PageType, label: string) => (
    <button
      type="button"
      onClick={() => transition(target)}
      aria-current={page === target ? "page" : undefined}
      className={clsx(
        "rounded-md px-2 py-1 text-base transition-[color,background-color,transform] duration-150 ease-out hover:bg-surface active:scale-[0.97] motion-reduce:active:scale-100",
        page === target
          ? "text-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );

  return (
    <main className="flex min-h-screen flex-col items-center px-4 pb-24 md:px-8">
      <nav className="flex w-full max-w-3xl flex-col-reverse justify-between gap-6 py-10 md:flex-row md:items-end">
        <div className="-ml-2 flex items-end gap-1">
          {tab("projects", "Projects")}
          {tab("resume", "Resume")}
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
      </section>
    </main>
  );
}
