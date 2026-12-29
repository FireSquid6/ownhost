export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { scheduleMaintenance } = await import('./lib/maintenance')
    scheduleMaintenance()
  }
}
