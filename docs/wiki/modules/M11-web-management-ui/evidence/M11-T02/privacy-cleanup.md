# Privacy and cleanup

- Browser assertions reject authorization-header material, OAuth transaction state, renewal-credential names,
  and local absolute paths.
- OAuth domain fixtures contain handles and lifecycle labels only; no authorization code, state, access token,
  refresh token, identity mapping, prompt, response, or tool content is stored or rendered.
- The UI uses no local/session storage and fixture substitution is marked in the DOM.
- Playwright fixture server exits with the test run; screenshots contain synthetic opaque handles only.
