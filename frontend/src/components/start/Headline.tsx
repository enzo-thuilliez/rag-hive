/**
 * The question the app answers. Each line fills the width by the width of its letters alone; a
 * word that is pointed at takes room from its neighbours.
 */
export function Headline() {
  return (
    <div className="ask">
      <h1>
        <span className="ask-line ask-first">
          <span>Which</span> <span>pipeline</span>
        </span>{" "}
        <span className="ask-rest">
          <span className="ask-line ask-second">
            <span>reads</span> <span>your</span>
          </span>{" "}
          <span className="ask-line ask-third">
            <span>PDF</span> <span>best?</span>
          </span>
        </span>
      </h1>
    </div>
  );
}
