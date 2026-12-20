import VolumeStore from './volume'
import SnapshotStore from './volumeSnapshot'
import SnapshotClassStore from './volumeSnapshotClasses'

const apiVersion = 'snapshot.storage.k8s.io/v1'
const params = { name: 'copy', type: 'test-class' }

beforeEach(() => {
  global.request = { post: jest.fn().mockResolvedValue({}) }
})

afterEach(() => {
  delete global.request
})

test('snapshot class uses the stable API', async () => {
  await new SnapshotClassStore().create({ driver: 'test.invalid' })
  expect(request.post).toHaveBeenCalledWith(
    'apis/snapshot.storage.k8s.io/v1/volumesnapshotclasses',
    expect.objectContaining({ apiVersion, kind: 'VolumeSnapshotClass' })
  )
})

test('both snapshot creation paths send the same PVC source', async () => {
  const volume = new VolumeStore()
  volume.detail = { namespace: 'demo', name: 'data' }
  await volume.createSnapshot(params)
  await new SnapshotStore().createSnapshot({
    ...params,
    namespace: 'demo',
    sourceName: 'data',
  })
  expect(request.post).toHaveBeenCalledTimes(2)
  for (const [url, body] of request.post.mock.calls) {
    expect(url).toBe(
      'apis/snapshot.storage.k8s.io/v1/namespaces/demo/volumesnapshots'
    )
    expect(body.apiVersion).toBe(apiVersion)
    expect(body.spec).toEqual({
      volumeSnapshotClassName: 'test-class',
      source: { persistentVolumeClaimName: 'data' },
    })
  }
})
