import WarpBackground from './WarpBackground';

export interface ToastItem {
  id: number;
  message: string;
}

export default function Toasts({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id}>
          <WarpBackground
            className="toast-warp"
            perspective={150}
            beamsPerSide={3}
            beamSize={9}
            beamDelayMax={2.8}
            beamDuration={3.2}
            gridColor="rgba(243, 239, 231, 0.13)"
          />
          <span className="toast-message">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
