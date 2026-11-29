export function FieldError({ id, errors }: {
  id: string
  errors: readonly ({ message: string } | undefined)[]
}) {
  const message = errors.find((error) => error)?.message
  if (!message) return null
  return <p id={id} className="error" role="alert">{message}</p>
}
