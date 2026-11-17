import KineticText from './KineticText';

export default function Landing() {
  return (
    <section className="landing" aria-labelledby="landing-title">
      <h1 className="landing-mark" id="landing-title">
        <KineticText text="visualize" className="landing-word" />
        <span className="brand-dot" aria-hidden="true">
          .
        </span>
      </h1>
    </section>
  );
}
