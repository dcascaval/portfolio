import { ForwardRefExoticComponent } from "react";
import {
  EnvelopeClosedIcon,
  LinkedInLogoIcon,
  GitHubLogoIcon,
  InstagramLogoIcon,
} from "@radix-ui/react-icons";
import { IconProps } from "@radix-ui/react-icons/dist/types";

type LogoButtonProps = {
  href: string;
  icon: ForwardRefExoticComponent<IconProps>;
};

const LogoButton = ({ href, icon: Icon }: LogoButtonProps) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-[color,background-color,transform] duration-150 ease-out hover:bg-surface hover:text-foreground active:scale-[0.97] motion-reduce:active:scale-100"
  >
    <Icon className="h-4 w-4 min-w-4" />
  </a>
);

export const Profile = () => (
  <div className="mb-6 flex min-w-fit md:mb-0">
    <div>
      <img
        className="relative h-11 w-11 min-w-11 rounded-full"
        alt="Profile picture"
        src="/profile.jpg"
        width={50}
        height={50}
      />
    </div>
    <div className="px-4">
      <p className="text-base font-semibold tracking-tight">Dan Cascaval</p>
      <p className="text-sm text-muted-foreground">dan@cascaval.org</p>
    </div>
    <div className="grid grid-cols-2">
      <LogoButton href="mailto:dan@cascaval.org" icon={EnvelopeClosedIcon} />
      <LogoButton
        href="https://www.linkedin.com/in/dan-cascaval/"
        icon={LinkedInLogoIcon}
      />
      <LogoButton
        href="https://www.instagram.com/de.methodic/"
        icon={InstagramLogoIcon}
      />
      <LogoButton href="https://github.com/dcascaval" icon={GitHubLogoIcon} />
    </div>
  </div>
);
