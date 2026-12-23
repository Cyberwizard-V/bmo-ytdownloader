# Signing BMO

Unsigned programs from the internet make Windows SmartScreen show a warning. The release workflow can sign both downloads through [SignPath Foundation](https://signpath.org), which is free for open source projects it accepts.

## Turning it on

1. Apply at [signpath.org/apply](https://signpath.org/apply). Both GitHub and SignPath need two-factor sign-in.
2. After approval, create a project named `bmo-ytdownloader` with a signing policy named `release-signing`, link GitHub as its trusted build system, and use the artifact configuration below.
3. In the GitHub repository, open **Settings**, **Secrets and variables**, **Actions**. Add the variable `SIGNPATH_ORGANIZATION_ID` and the secret `SIGNPATH_API_TOKEN`.
4. Update the code signing policy in the README with the attribution SignPath asks for.

From then on a release waits for you to approve it in SignPath, then publishes the signed files. Without those settings, releases are published unsigned as before.

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <zip-file>
    <pe-file path="BMO-portable.exe" product-name="BMO"><authenticode-sign /></pe-file>
    <pe-file path="BMO-setup.exe" product-name="BMO"><authenticode-sign /></pe-file>
  </zip-file>
</artifact-configuration>
```

## What to expect

A signature shows who published BMO and proves the file wasn't changed. It doesn't silence SmartScreen on day one: Microsoft also wants to see [a history of clean downloads](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation). That history carries over between signed releases. Unsigned ones start from zero every time.
