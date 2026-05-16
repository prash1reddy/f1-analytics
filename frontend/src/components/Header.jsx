import styles from './Header.module.css'

export default function Header() {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <span className={styles.logo}>F1</span>
          <div className={styles.brandText}>
            <span className={styles.title}>ANALYTICS</span>
            <span className={styles.subtitle}>PERFORMANCE INTELLIGENCE PLATFORM</span>
          </div>
        </div>

        <nav className={styles.nav}>
          <span className={styles.navItem + ' ' + styles.active}>STANDINGS</span>
          <span className={styles.navItem + ' ' + styles.soon}>HEAD-TO-HEAD</span>
          <span className={styles.navItem + ' ' + styles.soon}>STRATEGY</span>
        </nav>

        <div className={styles.status}>
          <span className={styles.statusDot} />
          <span className={styles.statusText}>LIVE DATA</span>
        </div>
      </div>
      <div className={styles.redBar} />
    </header>
  )
}