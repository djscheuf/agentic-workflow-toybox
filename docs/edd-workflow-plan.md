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

### Agentic Action Tracing
All Agentic actions, whether Evals, or EDD Plan/Do need to be traceable and observable. This means we need to be able to see what actions were taken, and what results were produced. So leveraging the Devin Trace export and pusing those to the workflow state storage is necessary for the Workflow Agentic actions. For teh Evals, the costs are already captured as part of the Eval results, so that should be sufficient.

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

## Thoughts on the Workflow
I want the workflow to fail fast, with clear error messages, and detailed logs. 

I want to be able to run multiple instances in parallel on different configurations. That means the workflow need to be able to to detect potential collisions, and bail out before they happen. Mutex is one option. State directories with Zettel ids is another. To detect 'impact scope' collisions, we need the skill to be changed from the incoming config, AND to ensure that the EDD-Do ONLY changes stuff within it's scope. 

When we start the workflow, it should create it's start directory, and confirm it hace access to the folder. 
Logs go to the state directory. 

Then the workflow should verify the config file is valid, and that the skill folder exists, that it can detect Test cases, and an Eval Suite. (with logs)

If the config is invalid, the workflow should fail fast with a clear error message about what is wrong. 

Then the workflow should run the current eval suite, and save the results to the state directory. 

Then the workflow shoudl compose the edd-plan input, likely capturing it to the state folder. 
With the edd-plan input, the workflow should invoke the EDD-Plan agent, with the input. 
Then the workflow should verify the output plan, confirming schema, and that the plan is executable. 
if the plan is No-change, or the plan is NOT executable( like wanting to change our of scope files), the workflow should exit with a clear message. In the Case of No-Change, then the workflow should resolve, with a result file indicating No-Change was determined, and reporting other summarized completion results. 

Then the Workflow should invoke the EDD-Do agent, with the plan file as input. 
Then the workflow should verify the output of the EDD-Do agent, confirming that the changes were made in an acceptable scope, likely using git? ( Might run into issues with parallel runs, solve later)

If the EDD-Do agent fails, or the changes are invalid, the workflow should exit with a clear error message. 

Then the Workflow should run the eval suite again, and save the  NEW results to the state directory too. 

Then the workflow should compare the old and new results, and determine if the changes were successful, partially successful, or failed. The workflow should create a result file indicating the outcome, and reporting other summarized completion results.



