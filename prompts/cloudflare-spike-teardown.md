# Prompt: tear down the Cloudflare spike and close it out

Read CLAUDE.md first. The spike's answer was "stop for now". Remove what it deployed to Cloudflare and keep the findings.

## 1. Remove the Cloudflare resources

Work from `../mannascript-cf-spike`. First list what exists with wrangler and the dashboard API, and write the list into the report (section below). Delete **only** resources the spike created, which all have names starting with `mannascript-spike`:

- the Workers `mannascript-spike` and `mannascript-spike-church`, including their Durable Object namespaces and their demo data;
- the Container application and its image(s) in Cloudflare's registry;
- the R2 bucket `mannascript-spike-files`: empty it, then delete it;
- any secrets, routes, custom domains, KV, Queues or other bindings made for the spike.

If anything with a different name looks connected, don't touch it; list it in the report for me to decide. Then list again and confirm that nothing named `mannascript-spike*` remains, and that `https://mannascript-spike.jeremy-8f8.workers.dev` no longer answers. Leave the Images binding alone if it is account-wide; just note whether anything is still billed for it.

## 2. Keep the findings

- On the spike branch, add a "Torn down" section at the end of `docs/spike/cloudflare-report.md`: the date, what was deleted, and the before and after lists.
- Keep the `spike/cloudflare` branch and its code. Don't delete it, merge it or push it. Remove the worktree folder with `git worktree remove ../mannascript-cf-spike` (this keeps the branch).
- On `main`, copy the report to `docs/spike/cloudflare-report.md`, and add an entry to `docs/DECISIONS.md`: "All-Cloudflare hosting: tested December 18, 2026, stopped. Reasons: async transactions don't roll back in Durable Objects (57 to rewrite), weaker audit-log guarantee, self-hosting would split the product. Revisit if those change; see docs/spike/cloudflare-report.md." Commit only those two files.

  An open pull request (#1, branch `fix/review-four`) touches `docs/DECISIONS.md`. If your change conflicts with it, put your entry at the end of the file so either can merge cleanly.

## 3. Report back

Tell me what was deleted, anything you left alone and why, and the commit hash on `main`.
