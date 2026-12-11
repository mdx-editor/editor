# Security Policy

## Reporting a vulnerability

Report security issues privately through GitHub: open the repository's **Security** tab and select **Report a vulnerability**. Do not open a public issue.

Include the affected version, the steps to reproduce, and the impact.

## Supported versions

Security fixes go into the latest release. Upgrade to the latest version to get them.

## Scope

MDXEditor sanitizes the HTML that it renders in the editor view. It does not sanitize the markdown that it outputs. Applications must sanitize that markdown, or the HTML generated from it, before they render it outside the editor.
