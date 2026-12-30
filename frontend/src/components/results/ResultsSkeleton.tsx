/** The shape of the results while they load. Appears only if that takes a moment. */
export function ResultsSkeleton() {
  return (
    <div className="results-page skeleton">
      <p role="status" className="sr-only">
        Loading the results
      </p>
      <div className="verdict" aria-hidden="true">
        <div className="verdict-text">
          <i className="bone" style={{ width: "46%" }} />
          <i className="bone bone-title" />
          <i className="bone bone-title" style={{ width: "62%" }} />
          <i className="bone" style={{ width: "80%" }} />
          <i className="bone" style={{ width: "66%" }} />
        </div>
        <div className="verdict-leader">
          <div className="jar">
            <div className="jar-glass" />
          </div>
        </div>
      </div>
      <div className="ranking" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <i key={index} className="bone bone-row" />
        ))}
      </div>
    </div>
  );
}
