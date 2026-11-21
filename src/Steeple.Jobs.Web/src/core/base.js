// The shared request modules use document-relative addresses (api/v1), and this
// site has nested addresses such as /role/{slug}. A page that reaches this
// script without a <base> (a role page rendered by the API) gets one before any
// request is made, which is why main.js imports this file first.

if (!document.querySelector('base')) {
  const base = document.createElement('base');
  base.href = '/';
  document.head.prepend(base);
}
