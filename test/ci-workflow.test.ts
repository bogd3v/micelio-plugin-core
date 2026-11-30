import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// The admin pages in CI run as shards under a verdict job, which is what branch protection requires.
// Read from ci.yml and run here, so that no red commit is pushed to see the verdict fail.

interface Step {
  name?: string
  if?: string
  run?: string
  env?: Record<string, string>
  shell?: string
  'continue-on-error'?: unknown
}

interface Job {
  name: string
  if?: string
  needs?: string | string[]
  container?: { image: string }
  strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown[]> }
  steps?: Step[]
  'continue-on-error'?: unknown
}

const workflow = parse(
  fs.readFileSync(fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)), 'utf8')
) as { jobs: Record<string, Job> }

const needsOf = (job: Job): string[] => [job.needs ?? []].flat()

function jobNamed(name: string): [id: string, job: Job] {
  const found = Object.entries(workflow.jobs).filter(([, job]) => job.name === name)
  expect(found, `jobs named ${name}`).toHaveLength(1)
  return found[0]!
}

/** The shard job: the one whose steps run the admin suite. */
function shardJob(): [id: string, job: Job] {
  const found = Object.entries(workflow.jobs).filter(([, job]) =>
    job.steps?.some((step) => step.run?.includes('test:admin'))
  )
  expect(found, 'jobs that run test:admin').toHaveLength(1)
  return found[0]!
}

describe('the admin pages in ci.yml', () => {
  it('Admin pages fails unless every shard passed', () => {
    const [shardsId, shards] = shardJob()
    const [, verdict] = jobNamed('Admin pages')
    expect(needsOf(verdict)).toEqual([shardsId])
    // A failed shard fails the matrix, and nothing turns a failure into a success on the way.
    for (const job of [shards, verdict]) {
      expect(job['continue-on-error']).toBeUndefined()
      for (const step of job.steps!) expect(step['continue-on-error']).toBeUndefined()
    }
    expect(verdict.steps).toHaveLength(1)
    const [step] = verdict.steps as [Step]
    expect(step.if).toBeUndefined()
    expect(step.shell).toBeUndefined()

    const expression = `\${{ needs.${shardsId}.result }}`
    // The step reads the result from its environment: an expression inside the script would not run here.
    expect(step.run).not.toContain('${{')
    expect(Object.values(step.env ?? {})).toContain(expression)
    const exitWith = (result: string) => {
      const env = Object.fromEntries(
        Object.entries(step.env!).map(([key, value]) => [key, value.replace(expression, result)])
      )
      // The default shell of a `run` step on a runner with no container.
      return spawnSync('bash', ['-e', '-c', step.run!], { env: { ...process.env, ...env } }).status
    }

    for (const result of ['failure', 'cancelled', 'skipped']) {
      expect(exitWith(result), result).toBe(1)
    }
    expect(exitWith('success')).toBe(0)
  })

  it('the admin pages run as three shards under the verdict Admin pages', () => {
    const [shardsId, shards] = shardJob()
    const { matrix, 'fail-fast': failFast } = shards.strategy!
    expect(matrix).toEqual({ shard: [1, 2, 3] })
    expect(failFast).toBe(false)
    const expand = (template: string, shard: unknown) =>
      template.replaceAll('${{ matrix.shard }}', String(shard))
    expect(matrix.shard!.map((shard) => expand(shards.name, shard))).toEqual([
      'Admin pages (1/3)',
      'Admin pages (2/3)',
      'Admin pages (3/3)',
    ])
    const commands = shards
      .steps!.map((step) => step.run ?? '')
      .filter((run) => run.includes('test:admin'))
    expect(commands).toHaveLength(1)
    expect(matrix.shard!.map((shard) => expand(commands[0]!, shard))).toEqual([
      'npm run test:admin -- --shard=1/3',
      'npm run test:admin -- --shard=2/3',
      'npm run test:admin -- --shard=3/3',
    ])
    expect(shards.container?.image).toBe('${{ needs.playwright-image.outputs.image }}')
    expect(needsOf(shards)).toContain('playwright-image')

    const [, verdict] = jobNamed('Admin pages')
    expect(needsOf(verdict)).toEqual([shardsId])
    // `always()`: a skipped required job would let the pull request merge. Not on the weekly
    // schedule, where the shards do not run either.
    expect(verdict.if).toBe("${{ always() && github.event_name != 'schedule' }}")
  })
})
