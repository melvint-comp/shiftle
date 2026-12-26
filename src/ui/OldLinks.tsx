import { useCallback, useEffect, useRef, useState } from 'react';
import { standDownRequest, withdrawAsks } from '../backend/asks';
import type { ClosedLinks } from '../store';
import { listNames } from '../words';

interface Job extends ClosedLinks {
  id: string;
  failed?: boolean;
}

const KEY = 'shiftle:links';

function waiting(): Job[] {
  try {
    const jobs = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // Anything that failed last time gets another go.
    return Array.isArray(jobs) ? jobs.map((job) => ({ ...job, failed: false })) : [];
  } catch {
    return [];
  }
}

/** Closes the links of a plan that was dropped or undone. They're kept until it works, so a reload doesn't leave anyone waiting. */
export function useOldLinks() {
  const [jobs, setJobs] = useState(waiting);
  const running = useRef(new Set<string>());

  useEffect(() => {
    try {
      if (jobs.length) localStorage.setItem(KEY, JSON.stringify(jobs));
      else localStorage.removeItem(KEY);
    } catch {
      // Storage is blocked. It still works until the page is closed.
    }
    for (const { id, manage, refs, failed } of jobs) {
      if (failed || running.current.has(id)) continue;
      running.current.add(id);
      (refs ? withdrawAsks(manage, refs) : standDownRequest(manage)).then(
        () => setJobs((all) => all.filter((job) => job.id !== id)),
        () => {
          running.current.delete(id);
          setJobs((all) => all.map((job) => (job.id === id ? { ...job, failed: true } : job)));
        },
      );
    }
  }, [jobs]);

  const close = useCallback((links: ClosedLinks | null | undefined) => {
    if (links) setJobs((all) => [...all, { ...links, id: crypto.randomUUID() }]);
  }, []);
  const failed = jobs.filter((job) => job.failed);
  const notice = failed.length > 0 && (
    <div className="warn" role="alert">
      <p>We couldn't update the links for {listNames([...new Set(failed.flatMap((job) => job.names))])}, so they may be out of date. Let them know they're not needed.</p>
      <p className="row">
        <button type="button" className="plain" onClick={() => setJobs((all) => all.map((job) => ({ ...job, failed: false })))}>Try again</button>
        <button type="button" className="plain" onClick={() => setJobs((all) => all.filter((job) => !job.failed))}>I've told them</button>
      </p>
    </div>
  );
  return { close, notice };
}
