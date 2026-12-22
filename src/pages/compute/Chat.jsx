import React, { useState, useRef, useEffect } from 'react'
import { getClusterUrl } from 'utils'
import styles from './index.scss'

export async function stream(reader, onChunk) {
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const lines = buffer.split('\n')
    buffer = done ? '' : lines.pop()
    for (const line of lines.filter(l => l.startsWith('data:'))) {
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      if (data) onChunk(JSON.parse(data))
    }
    if (done) throw new Error('推理流提前结束，请检查服务状态')
  }
}

export default function Chat({ url, service }) {
  const [history, set] = useState([])
  const [text, input] = useState('')
  const [temp, temperature] = useState(0.7)
  const [limit, max] = useState(512)
  const [stats, show] = useState('')
  const [busy, wait] = useState(false)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])
  async function send(e) {
    e.preventDefault()
    if (!text.trim() || busy) return
    const messages = [...history, { role: 'user', content: text }].slice(-19)
    const start = performance.now()
    let answer = ''
    let first
    let usage
    const control = new AbortController()
    abort.current = control
    wait(true)
    set(messages)
    input('')
    show('等待首个 Token…')
    try {
      const r = await fetch(getClusterUrl(`/${url}`), {
        method: 'POST',
        credentials: 'include',
        signal: control.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          messages,
          temperature: temp,
          max_tokens: limit,
        }),
      })
      if (
        !r.ok ||
        !r.headers.get('content-type')?.includes('text/event-stream')
      )
        throw new Error('请求失败，请检查服务、权限与模型对话模板')
      await stream(r.body.getReader(), item => {
        const part = item.choices?.[0]?.delta?.content
        if (item.usage) usage = item.usage
        if (part) {
          if (!first) {
            first = performance.now()
            show('生成中…')
          }
          answer += part
          set([...messages, { role: 'assistant', content: answer }])
        }
      })
      const elapsed = performance.now() - start
      show(
        `首 Token ${
          first ? `${Math.round(first - start)} ms` : '—'
        } · 输入 ${usage?.prompt_tokens ??
          '—'} · 输出 ${usage?.completion_tokens ?? '—'} · 平均 ${
          usage?.completion_tokens
            ? `${((1000 * usage.completion_tokens) / elapsed).toFixed(
                1
              )} Token/s`
            : '—'
        } · 总耗时 ${(elapsed / 1000).toFixed(2)} s`
      )
    } catch (err) {
      show(control.signal.aborted ? '已停止' : err.message)
      if (!answer) {
        set(messages.slice(0, -1))
        input(text)
      }
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className={styles.conversation} aria-live="polite">
        {history.length
          ? history.map((m, i) => (
              <div key={i}>
                <strong>
                  {m.role === 'user' ? '我' : service.metadata.name}
                </strong>
                <div>{m.content}</div>
              </div>
            ))
          : '输入问题，测试模型的对话效果。'}
      </div>
      <small>{stats}</small>
      <form data-editing={busy || !!text} onSubmit={send}>
        <textarea
          aria-label="输入问题"
          placeholder="请输入问题"
          disabled={busy}
          maxLength={12000}
          value={text}
          onChange={e => input(e.target.value)}
          rows={4}
          style={{ width: '100%', padding: 12 }}
        />
        <div className={styles.actions}>
          <label>
            温度{' '}
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={temp}
              onChange={e => temperature(+e.target.value)}
            />
          </label>
          <label>
            最大 Token{' '}
            <input
              type="number"
              min={1}
              max={4096}
              value={limit}
              onChange={e => max(+e.target.value)}
            />
          </label>
          {busy ? (
            <button type="button" onClick={() => abort.current.abort()}>
              停止生成
            </button>
          ) : (
            <button disabled={!text.trim()} className={styles.primary}>
              发送
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              set([])
              show('')
            }}
          >
            清空对话
          </button>
        </div>
      </form>
      <details>
        <summary>OpenAI 兼容 API 示例（集群内）</summary>
        <pre>{`curl ${service.status.endpoint}/chat/completions -H "Content-Type: application/json" -d '{"model":"${service.metadata.name}","messages":[{"role":"user","content":"你好"}]}'`}</pre>
      </details>
    </>
  )
}
