/** The bee of RAG Hive, made of hexagons, seen from above and heading right. Size it with CSS. */
export function Bee({ className = "" }: { className?: string }) {
  return (
    <svg className={`bee ${className}`} viewBox="0 0 56 48" aria-hidden="true">
      <g className="bee-wings">
        <path d="m33 18-6-15-10-1-5 7 7 9Z" />
        <path d="m33 30-6 15-10 1-5-7 7-9Z" />
      </g>
      <path className="bee-abdomen" d="m2 24 6-9h16l6 9-6 9H8Z" />
      <path className="bee-stripe" d="M9 15h4.5v18H9L6.6 29.4V18.6ZM18 15h5v18h-5Z" />
      <path className="bee-thorax" d="m27 24 4-7h8l4 7-4 7h-8Z" />
      <path className="bee-head" d="m41 24 3-5h6l3 5-3 5h-6Z" />
      <path className="bee-feeler" d="m50 20 4-5M50 28l4 5" />
    </svg>
  );
}
