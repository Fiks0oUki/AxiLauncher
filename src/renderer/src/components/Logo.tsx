import logoUrl from '../assets/axi-logo.png'

interface LogoProps {
  className?: string
}

function Logo({ className }: LogoProps): React.JSX.Element {
  return (
    <img
      src={logoUrl}
      alt="AxiLauncher"
      draggable={false}
      className={`select-none object-contain ${className ?? ''}`}
    />
  )
}

export default Logo
