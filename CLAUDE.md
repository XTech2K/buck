# Pull requests
Always include a link to the branch's preview in the description of every pull request, near the top:

```
**Preview:** https://<branch>-buck.xherrick2k.workers.dev
```

- Use the "Preview URL", which stays the same for the branch and follows its latest build. Don't use the "Unique Deployment URL", which belongs to a single build.
- `<branch>` is the branch name, such as `claude-dev`. If the name is long or has anything but lowercase letters, digits and dashes, the address may differ, so copy the Preview URL from the end of the Cloudflare build log. If you can't read the log, ask for the link instead of guessing.
- The link only works after the branch's first build has finished.
