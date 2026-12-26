/**
 * MILESTONES: EACH ONE ITS OWN BRANCH AND ITS OWN DRAFT PULL REQUEST, WITH THE CHECKLIST AND THE WORK LOG IN IT, AND A PREVIEW LINK IF THERE IS ONE.
 *
 * PLAN.md (planDoc.ts) cuts a new project into milestones, M0 (scaffold, CI, a preview)
 * to the last. Each is a unit a person can look at and say yes or no to:
 *
 *   branch   `tailzu/m<k>-<slug>`: m0-scaffold-ci-and-preview. A branch Tailzu makes is its own
 *            (code/projects.ts), so it commits to it freely; the policy still guards every
 *            other branch and every workflow file.
 *   PR       a DRAFT pull request into the default branch, whose description is the milestone's
 *            acceptance checklist (`- [ ]` lines), its checks, and the work log (work/worklog.ts),
 *            rewritten as the work goes on. Nothing merges without the person's yes.
 *   preview  the link a host (Vercel, Netlify, Cloudflare Pages) made for the pull request. It is
 *            looked for in the PR commit's deployments, then its statuses, then its check runs;
 *            a host's own dashboard link is not a preview (only a *.vercel.app, *.netlify.app,
 *            *.pages.dev or *.workers.dev address, or any other https address the deployment
 *            names). With none, the person gets a one-time tip, kept per project, to connect a host.
 *
 * Nothing here merges, force-pushes or touches a workflow file. What it does ask of GitHub: make a
 * branch, open a draft pull request, change the description of the pull request it opened, and read
 * (the App needs Deployments, Commit statuses and Checks: read for previews; without them the tip is shown).
 */

// ------------------------------------------------------------------- the branch


/** The words of a title that make a branch name: ASCII words in lower case joined by "-", 32 characters at most; "work" when there are none. */
export function milestoneSlug(title: string): string {
  const slug = (String(title).match(/[A-Za-z0-9]+/g) ?? []).join("-").toLowerCase().slice(0, 32).replace(/-+$/, "");
  return slug || "work";
}

/** `tailzu/m<k>-<slug>`. */
export function milestoneBranch(k: number, title: string): string {
  const n = Number.isSafeInteger(k) && k >= 0 && k <= 99 ? k : 0;
  return `tailzu/m${n}-${milestoneSlug(title)}`;
}


















