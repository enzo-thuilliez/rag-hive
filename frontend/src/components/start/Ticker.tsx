const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** A number whose digits roll to their new value, like a meter. */
export function Ticker({ value }: { value: number }) {
  const digits = String(value).split("");
  return (
    <span className="ticker">
      <span className="sr-only">{value}</span>
      {digits.map((digit, index) => (
        // Counted from the right, so units stay units when the number gets longer.
        <span key={digits.length - index} className="ticker-digit" aria-hidden="true">
          <span style={{ transform: `translateY(${String(Number(digit) * -10)}%)` }}>
            {DIGITS.map((one) => (
              <i key={one}>{one}</i>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}
