/** "10 h 54 min" with small units. It arrives with a short lift each time the value changes. */
export function Figure({ children }: { children: string }) {
  return (
    <strong className="an-figure">
      <span key={children}>
        {children.split(' ').map((word, index) => (/\d/.test(word) || word === '—'
          ? <span key={index}>{index > 0 && ' '}{word}</span>
          : <small key={index}> {word}</small>))}
      </span>
    </strong>
  );
}
