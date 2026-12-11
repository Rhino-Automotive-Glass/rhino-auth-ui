/** Pieces shared by the screens, so every screen's heading and links match. */

export const screenLinkClass = 'font-medium text-blue-600 hover:text-blue-500'

export function ScreenHeading({ title, intro }: { title: string; intro?: string }) {
  return (
    <div className="text-center">
      <h2 className="text-2xl font-bold text-slate-900 mb-2">{title}</h2>
      {intro && <p className="text-sm text-slate-600">{intro}</p>}
    </div>
  )
}
