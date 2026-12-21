import React from 'react'
import { mount } from 'enzyme'
import { Form } from '@kube-design/components'
import { ArrayInput, ContainerPort } from 'components/Inputs'
import ContainerForm from '../index'
import Ports from './index'

jest.mock('../Environments', () => () => null)
jest.mock('../ContainerSetting', () => () => null)

function renderPorts(data, withService = false) {
  return mount(
    <Form data={data}>
      <Ports withService={withService} data={data} />
    </Form>
  )
}

it('allows a workload without ports to submit without generating a port', () => {
  const data = {}
  const form = renderPorts(data)
  expect(form.find(ContainerPort)).toHaveLength(0)
  const onSave = jest.fn()
  const editor = new ContainerForm({ data, onSave })
  editor.formRef.current = form.instance()
  editor.handleSubmit()
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).not.toHaveProperty('ports')
  form.unmount()
})

it('allows deleting the last port even immediately after adding it', () => {
  jest.useFakeTimers()
  const data = {}
  const form = renderPorts(data)
  form
    .find(ArrayInput)
    .instance()
    .handleAdd()
  form.update()
  expect(form.find(ContainerPort)).toHaveLength(1)
  form
    .find(ArrayInput)
    .instance()
    .handleDelete(0)
  form.update()
  jest.runOnlyPendingTimers()
  expect(data.ports).toEqual([])
  form.unmount()
  jest.useRealTimers()
})

it('validates configured ports and keeps service ports mandatory', () => {
  const port = { name: 'http-0', containerPort: 8080 }
  const validate = (withService, ports) => {
    const callback = jest.fn()
    new Ports({ withService }).portsValidator({}, ports, callback)
    expect(callback).toHaveBeenCalledTimes(1)
    return callback.mock.calls[0][0]
  }
  expect(validate(false, [port])).toBeUndefined()
  expect(validate(false, [{ name: 'http-0' }])).toBeTruthy()
  expect(validate(false, [port, port])).toBeTruthy()
  expect(validate(true, [])).toBeTruthy()
  expect(validate(true, [port])).toBeTruthy()
  expect(validate(true, [{ ...port, servicePort: 80 }])).toBeUndefined()
})
