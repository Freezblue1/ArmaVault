import type { ReactNode } from 'react';
import { useServices } from './services';

/**
 * A link that leaves the app: web addresses open in the system browser, library images in the
 * system viewer. Without a desktop shell (tests, plain browser) it behaves like a normal link.
 */
export function ExternalLink(props: { href: string; kind?: 'web' | 'media'; className?: string; children: ReactNode }) {
  const services = useServices();
  const media = props.kind === 'media';
  const canOpen = media ? Boolean(services.openMedia) : Boolean(services.openExternal);
  return (
    <a className={props.className} href={props.href} target="_blank" rel="noreferrer"
      onClick={(e) => {
        if (!canOpen) return;
        e.preventDefault();
        void (media ? services.openMedia?.(props.href) : services.openExternal?.(props.href))?.catch(() => undefined);
      }}>
      {props.children}
    </a>
  );
}
