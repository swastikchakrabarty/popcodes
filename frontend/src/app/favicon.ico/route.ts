const ICON_SVG = `<svg width="32" height="32" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="2" y="2" width="60" height="60" rx="12" fill="#0B0D10" stroke="#C7A978" stroke-width="3"/>
  <rect x="19" y="19" width="26" height="26" rx="4" fill="#17191C" stroke="#DFC38F" stroke-width="2.5"/>
  <rect x="27" y="27" width="10" height="10" rx="2" fill="#34D399"/>
</svg>`;

export function GET() {
  return new Response(ICON_SVG, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}

