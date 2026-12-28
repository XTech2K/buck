# Pull requests
Always include a link to the branch's preview in the description of every pull request, near the top:

```
**Preview:** https://<branch>-buck.xherrick2k.workers.dev
```

- Use the "Preview URL", which stays the same for the branch and follows its latest build. Don't use the "Unique Deployment URL", which belongs to a single build.
- `<branch>` is the branch name, such as `claude-dev`. If the name is long or has anything but lowercase letters, digits and dashes, the address may differ, so copy the Preview URL from the end of the Cloudflare build log. If you can't read the log, ask for the link instead of guessing.
- The link only works after the branch's first build has finished.

# Testing before a push
Before pushing changes to anything in `cloudflare/`, run both of these there, and fix any failures first:

- `npm test`
- `npm run test:browser`, which plays the game in simulated computers, phones and tablets

If the change affects what players see or do, also test that change itself in a browser, using the tools in `cloudflare/test/browser/helpers.js`. The README explains how. Keep the new test if it checks something that should stay true, and otherwise delete it before committing.

If the browsers aren't installed and you can't install them, push anyway, but say clearly that the browser tests were not run. Say so in the pull request too, if there is one. Simulated phones don't have real share menus or Home Screen installs, so list anything like that as still to be checked by hand.
