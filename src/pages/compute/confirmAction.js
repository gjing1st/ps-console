import styles from './index.scss'

// Use textContent for names that came from the cluster.
export default function confirmAction(message) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = styles.confirm
    dialog.setAttribute('aria-label', message)
    const text = document.createElement('p')
    text.textContent = message
    dialog.appendChild(text)
    const cancel = document.createElement('button')
    cancel.textContent = '取消'
    cancel.onclick = () => dialog.close('cancel')
    const confirm = document.createElement('button')
    confirm.textContent = '确认操作'
    confirm.onclick = () => dialog.close('ok')
    dialog.append(cancel, confirm)
    dialog.addEventListener(
      'close',
      () => {
        const ok = dialog.returnValue === 'ok'
        dialog.remove()
        resolve(ok)
      },
      { once: true }
    )
    document.body.appendChild(dialog)
    dialog.showModal()
  })
}
