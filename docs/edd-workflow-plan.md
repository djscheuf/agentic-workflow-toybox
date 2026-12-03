# Eval-Driven Development Workflow Plan

## Overview
EDD is the TDD equivalent for building skill. But like TDD, that means we must start from requirements, and existing systems and take those in context. This document/plan, will outline to workflow for a single inner loop of EDD. I expect loosely the following flow:
1. Inspect current state (Test Cases Exist, Skill exists, Eval Suite Exists, Current pass rate etc.)
2. (Plan) Identify the next Test to Implement, or the next Improvement to be Made. 
3. (Do) Implement the test or improvement.
4. (Check) Run the eval suite to see if the skill has improved.
5. (Review) Document Results. 

All of this will need to occur in an observable, traceable, and reproducible manner.

Since this workflow relies on skills itself, we will need to apply EDD manually to build and improve this workflow. 

## Conventions

### Eval Suite location
The way I compose Skills and Workflows previously assumed that the Skill housed the test sets, and test fixtures, while the configuration of the suite lived in a different folder. I don't want to require that anymore. Therefore we will confirm that the `tools/prompt-eval/` supports running an eval suite defined in the skill itself, and does not collapse due to path issues. 

### EDD State Storage
The state of the workflow must to be stored so that later steps can reference earlier results. For instance, the current state of the evals must be stored so that the planner can use it for input. This state is separate from the skill, and from the workflow configuration. So let's include it as part of the input to the workflow, so that state storage can be configured and controlled, ideally allowing for parallel runs. 

But controlling this also means that we must pass additional configuration beyond the eval suite to the prompt-eval tool to control where the results file gets written. 

### Test-case Association
EDD Assumes we can see improvement between runs. In a programatic sense that means we need to be able to identify particular tests, and particular test cases so we can see improvement in specific areas, and connect changes to the test cases they are meant to cover. This have two parts:
1. We need a structured test case format, which can be easily machine read
2. We need a way to associated specific evaluation tests with specific test cases, like by id. 

## Contracts

### Workflow Input
- A single config file with the following:
  - The skill to be improved
  - Root folder for workflow state storage. 
  - Run Limits (time, tokens, etc.)

### Eval Suite Input
- Path to Eval Suite
- Path to write Eval Results

### EDD-Plan Input
- Path to Skill Folder
    - Test Cases to be Conventionally discovered
- Path to Eval Suite
    - Test Sets to be discovered from the suite?
- Path to Previous Results file
    - Result file contains path to suite that created the results, so do we need to pass it again?
- Path to Workflow State Storage

### EDD-Plan OUTPUT
- Change Decision (Add Test, Improve Skill, Modify Tests, No Change)
- Description (Breif Written explanation of the change to be made)
- Hypothesized Impact
    - Either a written explanation, or a list of test-case IDs that would be impacted

### EDD-Do Input
- Path to Skill Folder
- Path to Workflow State Storage
- Path to Plan File

### EDD-Do Output
- Sentinel File claiming completion. 
- Changes to Skill Files (Prompt, Tests, Test Fixtures, etc.)

### Workflow Output
- Result: Success, Neutral, Failure, or No Change
- Duration in Seconds
- Token Usage
- Changes: List of files modified