import { Link } from "react-router";
import { useComb } from "../comb/scene";
import { Bee } from "../components/Bee";

/** Shown for an address that leads nowhere. */
export function NotFoundPage() {
  useComb("sulphur");
  return (
    <section className="results-empty">
      <title>Empty cell · RAG Hive</title>
      <Bee />
      <h1 className="stretch">Empty cell</h1>
      <p>No bee ever built a page at this address.</p>
      <Link className="btn" to="/">
        Back to the start
      </Link>
    </section>
  );
}
