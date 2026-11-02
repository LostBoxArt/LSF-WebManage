export default {
  contentSecurityPolicy: `
    default-src 'self';
    script-src 'self';
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    style-src 'self' 'unsafe-inline';
    style-src-elem 'self' 'unsafe-inline';
    font-src 'self';
    img-src 'self' data:;
  `,
  xContentTypeOptions: 'nosniff'
}; 